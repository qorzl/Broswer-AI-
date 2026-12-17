import type {ChatCompletionMessageParam} from "@mlc-ai/web-llm/lib/openai_api_protocols/chat_completion";

export type SavedChat = {
    id: string;
    title: string;
    titleEdited?: boolean;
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
        && (chat.titleEdited === undefined || typeof chat.titleEdited === 'boolean')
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
    const previous = chats.find(chat => chat.id === id);
    const automaticTitle = typeof first?.content === 'string'
        ? first.content.replace(/\s+/g, ' ').trim().slice(0, 60) || 'New chat'
        : 'New chat';
    const title = previous?.titleEdited ? previous.title : automaticTitle;
    return [{id, title, titleEdited: previous?.titleEdited, updatedAt: Date.now(), messages: textMessages},
        ...chats.filter(chat => chat.id !== id)];
}

export function renameChat(chats: SavedChat[], id: string, title: string): SavedChat[] {
    const trimmed = title.trim();
    if (!trimmed) throw new Error('Chat name cannot be empty.');
    return chats.map(chat => chat.id === id ? {...chat, title: trimmed, titleEdited: true} : chat);
}

export function filterChats(chats: SavedChat[], query: string): SavedChat[] {
    const search = query.trim().toLocaleLowerCase();
    if (!search) return chats;
    return chats.filter(chat => chat.title.toLocaleLowerCase().includes(search)
        || chat.messages.some(message => messageText(message).toLocaleLowerCase().includes(search)));
}

export function writeChats(storage: Storage, chats: SavedChat[]) {
    storage.setItem(CHAT_HISTORY_KEY, JSON.stringify(chats));
}
