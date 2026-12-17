import type {ChatCompletionMessageParam, ChatCompletionUserMessageParam} from "@mlc-ai/web-llm/lib/openai_api_protocols/chat_completion";
import type {MLCEngine} from "@mlc-ai/web-llm";
import {setDownloadStatus, setMessageHistory} from "./redux/llmSlice.ts";
import {dispatch, getState} from "./redux/store.ts";

export const VISION_MODEL = 'Phi-3.5-vision-instruct-q4f16_1-MLC';

let model: MLCEngine | undefined;
let activeModelId: string | undefined;

export async function interruptPrompt() {
    if (model) {
        await model.interruptGenerate();
    }
}

export async function downloadModel(name: string): Promise<void> {
    try {
        dispatch(setDownloadStatus('loading LLM library'));
        const {CreateMLCEngine} = await import("@mlc-ai/web-llm");
        dispatch(setDownloadStatus('loading model ' + name));
        if (model) {
            const previous = model;
            model = undefined;
            activeModelId = undefined;
            await previous.unload();
        }
        model = await CreateMLCEngine(name, {
            initProgressCallback: progress => {
                if (progress.text) dispatch(setDownloadStatus(progress.text));
            },
        });
        activeModelId = name;
    } catch (error) {
        dispatch(setDownloadStatus('Model could not be loaded.'));
        console.error(error);
        throw error;
    }
    dispatch(setDownloadStatus('done'));
    const downloaded = readDownloadedModels();
    if (!downloaded.includes(name)) {
        localStorage.setItem('downloaded_models', JSON.stringify([...downloaded, name]));
    }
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
