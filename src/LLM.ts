import type {ChatCompletionMessageParam, ChatCompletionUserMessageParam} from "@mlc-ai/web-llm/lib/openai_api_protocols/chat_completion";
import type {MLCEngine, ModelRecord} from "@mlc-ai/web-llm";
import {setDownloadStatus, setMessageHistory, setCriticalError} from "./redux/llmSlice.ts";
import {dispatch, getState} from "./redux/store.ts";

export const VISION_MODEL = 'Phi-3.5-vision-instruct-q4f16_1-MLC';

export async function getModels(): Promise<ModelRecord[]> {
    const {prebuiltAppConfig, ModelType} = await import("@mlc-ai/web-llm");
    return prebuiltAppConfig.model_list
        .filter(record => record.model_id === VISION_MODEL
            || ((record.model_type === undefined || record.model_type === ModelType.LLM)
                && /-q4f(?:16|32)_1-MLC/.test(record.model_id)))
        .sort((a, b) => (a.vram_required_MB ?? Infinity) - (b.vram_required_MB ?? Infinity)
            || a.model_id.localeCompare(b.model_id));
}

let model: MLCEngine | undefined;
let activeModelId: string | undefined;

export async function unloadModel() {
    if (model) {
        const current = model;
        model = undefined;
        activeModelId = undefined;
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
        activeModelId = name;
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
    } catch (error) {
        console.error('Could not read the downloaded-model list:', error);
        return [];
    }
}

function fileToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') resolve(reader.result);
            else reject(new Error(`Could not read image ${file.name}`));
        };
        reader.onerror = () => reject(reader.error ?? new Error(`Could not read image ${file.name}`));
        reader.readAsDataURL(file);
    });
}

export async function sendPrompt(message: string, maxTokens = 1000, temperature = 0.7, images: File[] = []) {
    if (!model || !activeModelId) throw new Error("Model not loaded");
    const messagesHistory = getState(state => state.llm.messageHistory);
    const compatibleHistory: ChatCompletionMessageParam[] = messagesHistory.map(entry => {
        if (activeModelId === VISION_MODEL || entry.role !== 'user' || !Array.isArray(entry.content)) return entry;
        return {...entry, content: entry.content.filter(part => part.type === 'text').map(part => part.text).join('\n')};
    });
    const content: ChatCompletionUserMessageParam['content'] = activeModelId === VISION_MODEL && images.length
        ? [{type: 'text', text: message}, ...await Promise.all(images.map(async file => ({
            type: 'image_url' as const,
            image_url: {url: await fileToDataUrl(file)},
        })))]
        : message;
    const newUserMessage: ChatCompletionMessageParam = {role: 'user', content};
    let updatedHistory = [...messagesHistory, newUserMessage];
    dispatch(setMessageHistory(updatedHistory));

    const stream = await model.chat.completions.create({
        messages: [...compatibleHistory, newUserMessage],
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
