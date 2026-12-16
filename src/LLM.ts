import type {
    ChatCompletionMessageParam,
    ChatCompletionUserMessageParam,
} from "@mlc-ai/web-llm/lib/openai_api_protocols/chat_completion";
import type {MLCEngine} from "@mlc-ai/web-llm";
import {setDownloadStatus, setMessageHistory} from "./redux/llmSlice.ts";
import {dispatch, getState} from "./redux/store.ts";

let libraryCache: any = null;

async function getLibrary() {
    if (libraryCache) {
        return libraryCache;
    }
    const {CreateMLCEngine} = await import("@mlc-ai/web-llm");
    return {CreateMLCEngine};
}

let model: MLCEngine | undefined;
let activeModelId: string | undefined;

function fileToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
            if (typeof reader.result === 'string') {
                resolve(reader.result);
            } else {
                reject(new Error(`Could not read image ${file.name}`));
            }
        };
        reader.onerror = () => reject(reader.error ?? new Error(`Could not read image ${file.name}`));
        reader.readAsDataURL(file);
    });
}

export async function interruptPrompt() {
    if (model) {
        await model.interruptGenerate();
    }
}

export async function downloadModel(name: string) {
    try {
        dispatch(setDownloadStatus('loading LLM library'));
        const {CreateMLCEngine} = await getLibrary();
        dispatch(setDownloadStatus('loading model ' + name));
        if (model && activeModelId === name) {
            dispatch(setDownloadStatus('done'));
            return;
        }

        if (model) {
            await model.unload();
            model = undefined;
            activeModelId = undefined;
        }

        model = await CreateMLCEngine(name, {
            initProgressCallback: (progress: {text?: string}) => {
                if (progress?.text) {
                    dispatch(setDownloadStatus(progress.text));
                }
            },
        });
        activeModelId = name;
    } catch (error) {
        dispatch(setDownloadStatus('Model could not be loaded. Check WebGPU support and available device memory.'));
        console.error(error);
        throw error;
    }
    dispatch(setDownloadStatus('done'));

    const storedModels = localStorage.getItem('downloaded_models');
    let downloadedModels: string[] = [];
    if (storedModels) {
        try {
            const parsed: unknown = JSON.parse(storedModels);
            if (Array.isArray(parsed)) {
                downloadedModels = parsed.filter((entry): entry is string => typeof entry === 'string');
            }
        } catch (error) {
            console.error('Could not read the saved downloaded-model list:', error);
        }
    }
    localStorage.setItem('downloaded_models', JSON.stringify([...new Set([...downloadedModels, name])]));
}

export async function sendPrompt(
    message: string,
    maxTokens = 1000,
    temperature = 0.7,
    images: File[] = [],
) {
    if (!model || !activeModelId) {
        throw new Error("Model not loaded");
    }

    const supportsImages = activeModelId === 'Phi-3.5-vision-instruct-q4f16_1-MLC';
    const messagesHistory = getState(state => state.llm.messageHistory);
    const compatibleHistory: ChatCompletionMessageParam[] = messagesHistory.map(historyMessage => {
        if (supportsImages || historyMessage.role !== 'user' || !Array.isArray(historyMessage.content)) {
            return historyMessage;
        }
        return {
            ...historyMessage,
            content: historyMessage.content
                .filter(part => part.type === 'text')
                .map(part => part.text)
                .join('\n'),
        };
    });
    const userContent: ChatCompletionUserMessageParam['content'] = supportsImages && images.length > 0
        ? [
            {type: 'text', text: message},
            ...await Promise.all(images.map(async file => ({
                type: 'image_url' as const,
                image_url: {url: await fileToDataUrl(file)},
            }))),
        ]
        : message;
    const newUserMessage: ChatCompletionMessageParam = {role: 'user', content: userContent};
    let updatedHistory = [...compatibleHistory, newUserMessage];
    dispatch(setMessageHistory(updatedHistory));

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
