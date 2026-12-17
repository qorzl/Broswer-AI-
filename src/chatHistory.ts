import type {ChatCompletionMessageParam} from "@mlc-ai/web-llm/lib/openai_api_protocols/chat_completion";

export type SavedChat = {
    id: string;
    title: string;
    updatedAt: number;
    messages: ChatCompletionMessageParam[];
};

export const CHAT_HISTORY_KEY = 'browserllm_chat_history_v1';

export function messageText(message: ChatCompletionMessageParam): string {
    if (typeof message.content === 'string') return message.content;
    if (message.role === 'user' && Array.isArray(message.content)) {
        return message.content.map(part => part.type === 'text' ? part.text : '[Image attachment not saved]').join('\n');
    }
    return '';
}

export function readChats(storage: Storage): SavedChat[] {
    const raw = storage.getItem(CHAT_HISTORY_KEY);
    if (!raw) return [];
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value) || !value.every(chat =>
        chat && typeof chat.id === 'string' && typeof chat.title === 'string'
        && typeof chat.updatedAt === 'number' && Array.isArray(chat.messages)
        && chat.messages.every((message: unknown) =>
            message && typeof message === 'object'
            && 'role' in message && (message.role === 'user' || message.role === 'assistant')
            && 'content' in message && typeof message.content === 'string',
        ))) {
        throw new Error('Saved chat history has an invalid format.');
    }
    return value;
}

export function saveChat(chats: SavedChat[], id: string, messages: ChatCompletionMessageParam[]): SavedChat[] {
    const textMessages: ChatCompletionMessageParam[] = messages.flatMap(message => {
        if (message.role !== 'user' && message.role !== 'assistant') return [];
        return [{role: message.role, content: messageText(message)}];
    });
    if (!textMessages.length) return chats.filter(chat => chat.id !== id);
    const first = textMessages.find(message => message.role === 'user');
    const title = typeof first?.content === 'string'
        ? first.content.replace(/\s+/g, ' ').trim().slice(0, 60) || 'New chat'
        : 'New chat';
    return [{id, title, updatedAt: Date.now(), messages: textMessages}, ...chats.filter(chat => chat.id !== id)];
}

export function writeChats(storage: Storage, chats: SavedChat[]) {
    storage.setItem(CHAT_HISTORY_KEY, JSON.stringify(chats));
}
