import {test} from 'node:test';
import assert from 'node:assert/strict';
import {CHAT_HISTORY_KEY, filterChats, readChats, renameChat, saveChat, writeChats} from '../src/chatHistory.ts';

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

test('preserves image prompts as text without saving image data', () => {
    const store = storage();
    const chats = saveChat([], 'vision', [
        {role: 'user', content: [
            {type: 'text', text: 'What is in this picture?'},
            {type: 'image_url', image_url: {url: 'data:image/png;base64,private-image-data'}},
        ]},
        {role: 'assistant', content: 'A cat.'},
    ]);
    writeChats(store, chats);
    const restored = readChats(store);
    assert.equal(restored[0].title, 'What is in this picture? [Image attachment not saved]');
    assert.equal(restored[0].messages[0].content, 'What is in this picture?\n[Image attachment not saved]');
    assert.equal(restored[0].messages[1].content, 'A cat.');
    assert.ok(!store.getItem(CHAT_HISTORY_KEY).includes('private-image-data'));
});

test('renamed chats keep their titles after new messages and reload', () => {
    const store = storage();
    const original = saveChat([], 'first', [{role: 'user', content: 'Original'}]);
    const renamed = renameChat(original, 'first', '  Project ideas  ');
    const updated = saveChat(renamed, 'first', [...renamed[0].messages, {role: 'assistant', content: 'Ideas'}]);
    writeChats(store, updated);
    assert.equal(readChats(store)[0].title, 'Project ideas');
    assert.equal(original[0].title, 'Original');
    assert.throws(() => renameChat(updated, 'first', '  '), /cannot be empty/);
});

test('search finds chat titles or message contents without case sensitivity', () => {
    const first = saveChat([], 'first', [{role: 'user', content: 'Apple'}, {role: 'assistant', content: 'Blue sky'}]);
    const both = saveChat(first, 'second', [{role: 'user', content: 'Banana'}]);
    assert.deepEqual(filterChats(both, ' BLUE ').map(chat => chat.id), ['first']);
    assert.deepEqual(filterChats(both, 'banana').map(chat => chat.id), ['second']);
    assert.deepEqual(filterChats(both, 'missing'), []);
    assert.equal(filterChats(both, ' ').length, 2);
});
