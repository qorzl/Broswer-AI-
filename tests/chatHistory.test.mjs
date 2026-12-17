import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CHAT_HISTORY_KEY, readChats, saveChat, writeChats} from '../src/chatHistory.ts';

function storage() {
    const data = new Map();
    return {
        getItem: key => data.get(key) ?? null,
        setItem: (key, value) => data.set(key, value),
    };
}

test('saves, restores, and updates separate text conversations', () => {
    const store = storage();
    const first = saveChat([], 'first', [{role: 'user', content: '  Hello   world  '}, {role: 'assistant', content: 'Hi'}]);
    const both = saveChat(first, 'second', [{role: 'user', content: 'Another chat'}]);
    const updated = saveChat(both, 'first', [...first[0].messages, {role: 'user', content: 'Follow up'}]);
    writeChats(store, updated);
    const restored = readChats(store);
    assert.deepEqual(restored.map(chat => chat.id), ['first', 'second']);
    assert.equal(restored[0].title, 'Hello world');
    assert.equal(restored[0].messages.length, 3);
    assert.equal(first[0].messages.length, 2);
    assert.deepEqual(saveChat(restored, 'first', []).map(chat => chat.id), ['second']);
});

test('rejects malformed saved data rather than silently overwriting it', () => {
    const store = storage();
    store.setItem(CHAT_HISTORY_KEY, JSON.stringify([{id: 'bad', title: 'Bad', updatedAt: 1, messages: [{role: 'system', content: 'x'}]}]));
    assert.throws(() => readChats(store), /invalid format/);
    store.setItem(CHAT_HISTORY_KEY, '{');
    assert.throws(() => readChats(store), SyntaxError);
});
