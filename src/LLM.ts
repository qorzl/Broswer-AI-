import type {ChatCompletionMessageParam} from "@mlc-ai/web-llm/lib/openai_api_protocols/chat_completion";
import type {MLCEngine, ModelRecord} from "@mlc-ai/web-llm";
import {setDownloadStatus, setMessageHistory, setCriticalError} from "./redux/llmSlice.ts";
import {dispatch, getState} from "./redux/store.ts";

export async function getModels(): Promise<ModelRecord[]> {
    const {prebuiltAppConfig, ModelType} = await import("@mlc-ai/web-llm");
    return prebuiltAppConfig.model_list
        .filter(record => (record.model_type === undefined || record.model_type === ModelType.LLM)
            && /-q4f(?:16|32)_1-MLC/.test(record.model_id))
        .sort((a, b) => (a.vram_required_MB ?? Infinity) - (b.vram_required_MB ?? Infinity)
            || a.model_id.localeCompare(b.model_id));
}

let model: MLCEngine | undefined;

export async function unloadModel() {
    if (model) {
        const current = model;
        model = undefined;
        await current.unload();
    }
}

export async function interruptPrompt() {
    if (model) {
        await model.interruptGenerate();
    }
}

export async function downloadModel(name: string): Promise<boolean> {

    try {
        dispatch(setDownloadStatus('loading LLM library'));
        const {MLCEngine} = await import("@mlc-ai/web-llm");
        await unloadModel();
        dispatch(setDownloadStatus('loading model ' + name));
        model = new MLCEngine({
            initProgressCallback: (p) => {
                if (p.text) {
                    dispatch(setDownloadStatus(p.text));
                }
            }
        });
        await model.reload(name);
    } catch (error: unknown) {
        try {
            await unloadModel();
        } catch (cleanupError) {
            console.error('Could not unload the failed model:', cleanupError);
        }
        dispatch(setCriticalError(error instanceof Error ? error.message : String(error)));
        dispatch(setDownloadStatus('waiting'));
        console.error(error);
        return false;
    }
    dispatch(setDownloadStatus('done'));
    try {
        const downloaded = readDownloadedModels();
        if (!downloaded.includes(name)) {
            localStorage.setItem('downloaded_models', JSON.stringify([...downloaded, name]));
        }
    } catch (error) {
        console.error('Could not remember the downloaded model:', error);
    }
    return true;
}

export function readDownloadedModels(): string[] {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem('downloaded_models') ?? '[]');
        return Array.isArray(parsed) ? parsed.filter((m): m is string => typeof m === 'string') : [];
    } catch {
        return [];
    }
}

export async function sendPrompt(message: string, maxTokens = 1000, temperature = 0.7) {
    const messagesHistory = getState(state => state.llm.messageHistory);
    const newUserMessage: ChatCompletionMessageParam = {role: 'user', content: message};
    let updatedHistory = [...messagesHistory, newUserMessage];
    dispatch(setMessageHistory(updatedHistory));

    if (!model) {
        throw new Error("Model not loaded");
    }

    const stream = await model.chat.completions.create({
        messages: updatedHistory,
        stream: true,
        max_tokens: maxTokens,
        temperature,
    });
    const response: ChatCompletionMessageParam = {
        role: "assistant",
        content: ""
    };
    updatedHistory = [...updatedHistory, response];
    dispatch(setMessageHistory(updatedHistory));

    for await (const chunk of stream) {
        const delta = chunk?.choices?.[0]?.delta?.content ?? "";
        if (delta) {
            const current = getState(state => state.llm.messageHistory);
            const updated = [...current];
            const lastIndex = updated.length - 1;
            updated[lastIndex] = {
                ...updated[lastIndex],
                content: updated[lastIndex].content + delta
            };
            dispatch(setMessageHistory(updated));
        }
    }
}
