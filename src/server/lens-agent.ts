import { Type, type FunctionDeclaration, type Part } from '@google/genai';
import type { ToolExecutionTrace } from '../db/schema.ts';
import type { AppMode } from '../utils/domain.ts';
import {
  classifyGeminiError,
  createRequestId,
  getGeminiClient,
  LENS_MODELS,
  logAiDiagnostic,
  withGeminiRetry,
} from './gemini-service.ts';
import {
  buildLensApplicationContext,
  formatLensSystemInstruction,
  type ClientWorkspaceSnapshot,
  type ProfileResolutionStatus,
} from './lens-context.ts';
import {
  executeLensTool,
  lensToolDeclarations,
  VALID_PAGES,
  type LensClientAction,
  type PendingConfirmation,
} from './lens-tools.ts';

export { executeLensTool, lensToolDeclarations };
export type { LensClientAction, PendingConfirmation };

const MAX_AGENT_STEPS = 4;
let lastResponseId = 0;
function nextResponseMessageId(): number {
  const candidate = Date.now() * 100 + Math.floor(Math.random() * 100);
  if (candidate <= lastResponseId) {
    lastResponseId += 1;
    return lastResponseId;
  }
  lastResponseId = candidate;
  return candidate;
}

// Minimal safe declarations for stateless Firestore-backed execution
const LIGHTWEIGHT_LENS_TOOLS: FunctionDeclaration[] = [
  {
    name: 'navigate_to_page',
    description:
      'Navigate the Firework AI interface to a specific page when the user explicitly asks to go there or open it.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        page: {
          type: Type.STRING,
          description: `Target page ID: ${VALID_PAGES.join(', ')}`,
        },
      },
      required: ['page'],
    },
  },
  {
    name: 'set_user_mode',
    description:
      'Switch the user between Work Mode ("work") and Sleep Mode ("sleep") when explicitly requested.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: { type: Type.STRING, description: 'Target operating mode: "work" or "sleep"' },
      },
      required: ['mode'],
    },
  },
  {
    name: 'get_workspace_snapshot',
    description:
      'Read the authenticated user verified Firestore workspace summary (open tasks, active engagements, published projects, unread notifications).',
  },
];

export interface LensHistoryMessage {
  role: 'user' | 'model';
  content: string;
}

export interface LensAgentTurnInput {
  uid: string;
  email?: string | null;
  displayName?: string | null;
  photoUrl?: string | null;
  conversationId?: number;
  message: string;
  language: 'en' | 'ar';
  currentPage?: string;
  selectedProjectId?: number | null;
  multimodalContext?: string | null;
  history?: LensHistoryMessage[];
  workspaceContext?: ClientWorkspaceSnapshot | null;
  signal?: AbortSignal;
}

export type LensStreamEvent =
  | {
      type: 'meta';
      requestId: string;
      conversationId: number;
      model: string;
      profileStatus: ProfileResolutionStatus;
    }
  | { type: 'delta'; text: string }
  | { type: 'tool_start'; toolName: string; args: Record<string, unknown> }
  | { type: 'tool_result'; trace: ToolExecutionTrace }
  | { type: 'client_action'; action: LensClientAction }
  | {
      type: 'done';
      requestId: string;
      conversationId: number;
      persisted: boolean;
      message: {
        id: number;
        conversationId: number;
        role: 'model';
        content: string;
        toolCalls: ToolExecutionTrace[];
        createdAt: string | Date;
      };
      toolTraces: ToolExecutionTrace[];
      clientActions: LensClientAction[];
      pendingConfirmations: PendingConfirmation[];
      status: 'completed' | 'cancelled';
      profileStatus: ProfileResolutionStatus;
    }
  | {
      type: 'error';
      requestId: string;
      conversationId?: number | null;
      errorCategory: string;
      message: string;
      retryable: boolean;
    };

function executeLightweightTool(params: {
  name: string;
  args: Record<string, unknown>;
  workspaceContext?: ClientWorkspaceSnapshot | null;
  clientActions: LensClientAction[];
}): { trace: ToolExecutionTrace; result: Record<string, unknown> } {
  const { name, args, workspaceContext, clientActions } = params;

  if (name === 'navigate_to_page') {
    const requested = String(args.page ?? '').trim();
    if ((VALID_PAGES as readonly string[]).includes(requested)) {
      clientActions.push({ type: 'navigate', page: requested });
      return {
        trace: {
          toolName: name,
          args,
          status: 'success',
          summary: `Opened ${requested}.`,
          navigationTarget: requested,
        },
        result: { ok: true, navigatedTo: requested },
      };
    }
    return {
      trace: {
        toolName: name,
        args,
        status: 'error',
        summary: `Unknown page "${requested}".`,
      },
      result: { ok: false, error: `Unknown page "${requested}".` },
    };
  }

  if (name === 'set_user_mode') {
    const mode = String(args.mode ?? '').trim().toLowerCase();
    if (mode === 'work' || mode === 'sleep') {
      clientActions.push({ type: 'mode_changed', mode: mode as AppMode });
      return {
        trace: {
          toolName: name,
          args,
          status: 'success',
          summary: `Switched to ${mode === 'work' ? 'Work Mode' : 'Sleep Mode'}.`,
        },
        result: { ok: true, mode },
      };
    }
    return {
      trace: {
        toolName: name,
        args,
        status: 'error',
        summary: 'Mode must be "work" or "sleep".',
      },
      result: { ok: false, error: 'Mode must be "work" or "sleep".' },
    };
  }

  if (name === 'get_workspace_snapshot') {
    const snapshot = workspaceContext?.workspace ?? {
      openTasksCount: 0,
      activeEngagementsCount: 0,
      publishedProjectsCount: 0,
      unreadNotificationsCount: 0,
      topPendingTasks: [],
      activeProjects: [],
    };
    return {
      trace: {
        toolName: name,
        args,
        status: 'success',
        summary: `${snapshot.openTasksCount} open tasks, ${snapshot.activeEngagementsCount} active engagements.`,
      },
      result: { ok: true, snapshot },
    };
  }

  return {
    trace: {
      toolName: name,
      args,
      status: 'error',
      summary: `Tool "${name}" is not available in this context.`,
    },
    result: { ok: false, error: `Unsupported tool "${name}".` },
  };
}

/**
 * Lens AI streaming runner backed by client-side Firestore persistence:
 * 1. Client saves user message to Firestore (`ai_conversations/{id}/messages`).
 * 2. Express verifies Firebase ID token (`verifyIdToken`) and streams Gemini (`gemini-helium`).
 * 3. Client persists assistant message & executes emitted `client_action` events in Firestore.
 */
export async function runLensAgentStream(
  params: LensAgentTurnInput,
  emit: (event: LensStreamEvent) => void,
) {
  const requestId = createRequestId();
  const startedAt = Date.now();
  const conversationId: number = params.conversationId ?? Date.now();

  try {
    const appContext = await buildLensApplicationContext({
      uid: params.uid,
      email: params.email,
      displayName: params.displayName,
      photoUrl: params.photoUrl,
      language: params.language,
      currentPage: params.currentPage,
      selectedProjectId: params.selectedProjectId ?? null,
      workspaceContext: params.workspaceContext ?? null,
    });

    const sanitizedHistory: LensHistoryMessage[] = Array.isArray(params.history)
      ? params.history
          .filter(
            (m) =>
              m &&
              (m.role === 'user' || m.role === 'model') &&
              typeof m.content === 'string' &&
              m.content.trim().length > 0,
          )
          .slice(-16)
          .map((m) => ({
            role: m.role,
            content: m.content.trim().slice(0, 8000),
          }))
      : [];

    const lastMsg = sanitizedHistory[sanitizedHistory.length - 1];
    if (!lastMsg || lastMsg.role !== 'user' || lastMsg.content !== params.message.trim()) {
      sanitizedHistory.push({ role: 'user', content: params.message.trim() });
    }

    emit({
      type: 'meta',
      requestId,
      conversationId,
      model: LENS_MODELS.chat,
      profileStatus: appContext.profileStatus,
    });

    logAiDiagnostic({
      requestId,
      conversationId,
      model: LENS_MODELS.chat,
      streamingStatus: 'started',
      detail: 'firestore_client_persisted',
    });

    const systemInstruction = formatLensSystemInstruction(appContext, params.multimodalContext);

    const contents: Array<{ role: 'user' | 'model'; parts: Part[] }> = sanitizedHistory.map(
      (m) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.content }],
      }),
    );

    const ai = getGeminiClient();
    const toolTraces: ToolExecutionTrace[] = [];
    const clientActions: LensClientAction[] = [];
    const pendingConfirmations: PendingConfirmation[] = [];

    let accumulatedText = '';
    let wasCancelled = false;
    const executedToolKeys = new Set<string>();

    for (let step = 0; step < MAX_AGENT_STEPS; step += 1) {
      if (params.signal?.aborted) {
        wasCancelled = true;
        break;
      }

      const stream = await withGeminiRetry(
        () =>
          ai.models.generateContentStream({
            model: LENS_MODELS.chat,
            contents,
            config: {
              systemInstruction,
              tools: [{ functionDeclarations: LIGHTWEIGHT_LENS_TOOLS }],
            },
          }),
        {
          requestId,
          timeoutMs: 45_000,
          maxRetries: 2,
          signal: params.signal,
        },
      );

      let stepText = '';
      const stepModelParts: Part[] = [];
      const stepFunctionCalls: Array<{
        id?: string;
        name: string;
        args: Record<string, unknown>;
      }> = [];

      for await (const chunk of stream) {
        if (params.signal?.aborted) {
          wasCancelled = true;
          break;
        }

        const parts = chunk.candidates?.[0]?.content?.parts ?? [];
        let deltaText = '';
        for (const part of parts) {
          stepModelParts.push(part);
          if (part.functionCall?.name) {
            stepFunctionCalls.push({
              id: part.functionCall.id,
              name: part.functionCall.name,
              args: (part.functionCall.args as Record<string, unknown>) ?? {},
            });
          } else if (typeof part.text === 'string' && !part.thought) {
            deltaText += part.text;
          }
        }

        if (deltaText) {
          stepText += deltaText;
          accumulatedText += deltaText;
          emit({ type: 'delta', text: deltaText });
        }
      }

      if (wasCancelled || stepFunctionCalls.length === 0) {
        break;
      }

      contents.push({
        role: 'model',
        parts: stepModelParts.length > 0 ? stepModelParts : [{ text: stepText }],
      });

      const functionResponseParts: Part[] = [];
      let executedAnyNewCall = false;
      for (const call of stepFunctionCalls) {
        if (params.signal?.aborted) {
          wasCancelled = true;
          break;
        }

        const dedupeKey = `${call.name}:${JSON.stringify(call.args)}`;
        if (executedToolKeys.has(dedupeKey)) {
          functionResponseParts.push({
            functionResponse: {
              id: call.id,
              name: call.name,
              response: { ok: false, skipped: true, reason: 'Duplicate tool call already executed in this turn.' },
            },
          });
          continue;
        }
        executedToolKeys.add(dedupeKey);
        executedAnyNewCall = true;

        emit({ type: 'tool_start', toolName: call.name, args: call.args });

        const prevActionLen = clientActions.length;
        const { trace, result } = executeLightweightTool({
          name: call.name,
          args: call.args,
          workspaceContext: params.workspaceContext,
          clientActions,
        });

        toolTraces.push(trace);
        emit({ type: 'tool_result', trace });

        for (let i = prevActionLen; i < clientActions.length; i += 1) {
          emit({ type: 'client_action', action: clientActions[i] });
        }

        functionResponseParts.push({
          functionResponse: {
            id: call.id,
            name: call.name,
            response: result,
          },
        });
      }

      if (wasCancelled) {
        break;
      }

      contents.push({
        role: 'user',
        parts: functionResponseParts,
      });

      if (!executedAnyNewCall) {
        break;
      }

      if (accumulatedText.trim().length > 0 && !accumulatedText.endsWith('\n\n')) {
        accumulatedText += '\n\n';
        emit({ type: 'delta', text: '\n\n' });
      }
    }

    const finalContent =
      accumulatedText.trim() ||
      (wasCancelled
        ? 'Generation stopped.'
        : toolTraces.length > 0
          ? toolTraces.map((t) => `${t.toolName}: ${t.summary}`).join('\n')
          : 'No response returned from Gemini.');

    const responseMessage = {
      id: nextResponseMessageId(),
      conversationId,
      role: 'model' as const,
      content: finalContent,
      toolCalls: toolTraces,
      createdAt: new Date().toISOString(),
    };

    logAiDiagnostic({
      requestId,
      conversationId,
      model: LENS_MODELS.chat,
      durationMs: Date.now() - startedAt,
      streamingStatus: wasCancelled ? 'cancelled' : 'completed',
      httpStatus: 200,
    });

    emit({
      type: 'done',
      requestId,
      conversationId,
      persisted: false, // Persisted client-side in Firestore immediately on completion
      message: responseMessage,
      toolTraces,
      clientActions,
      pendingConfirmations,
      status: wasCancelled ? 'cancelled' : 'completed',
      profileStatus: appContext.profileStatus,
    });

    return {
      requestId,
      conversationId,
      persisted: false,
      message: responseMessage,
      toolTraces,
      clientActions,
      pendingConfirmations,
      status: wasCancelled ? ('cancelled' as const) : ('completed' as const),
      profileStatus: appContext.profileStatus,
    };
  } catch (error) {
    const classified = classifyGeminiError(error);
    logAiDiagnostic({
      requestId,
      conversationId,
      model: LENS_MODELS.chat,
      durationMs: Date.now() - startedAt,
      streamingStatus: classified.category === 'cancelled' ? 'cancelled' : 'failed',
      errorCategory: classified.category,
      httpStatus: classified.httpStatus,
      detail: classified.message,
    });

    emit({
      type: 'error',
      requestId,
      conversationId,
      errorCategory: classified.category,
      message: classified.message,
      retryable: classified.retryable,
    });

    throw Object.assign(new Error(classified.message), {
      httpStatus: classified.httpStatus,
      errorCategory: classified.category,
      retryable: classified.retryable,
      requestId,
    });
  }
}

export async function runLensAgentTurn(params: LensAgentTurnInput) {
  return runLensAgentStream(params, () => {});
}
