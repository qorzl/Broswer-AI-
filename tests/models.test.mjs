import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prebuiltAppConfig} from '@mlc-ai/web-llm';
import {selectModels, VISION_MODEL} from '../src/models.ts';

test('curates roughly half the catalog while retaining medium models and low-memory fallbacks', () => {
    const records = prebuiltAppConfig.model_list;
    const previous = records.filter(record => record.model_id === VISION_MODEL
        || ((record.model_type === undefined || record.model_type === 0)
            && /-q4f(?:16|32)_1-MLC/.test(record.model_id)));
    const models = selectModels(records);
    const middle = previous.filter(record => record.vram_required_MB >= 1500 && record.vram_required_MB < 3000);
    assert.ok(models.length >= previous.length * 0.45 && models.length <= previous.length * 0.55);
    assert.ok(middle.every(record => models.includes(record)));
    for (const id of [
        VISION_MODEL,
        'SmolLM2-360M-Instruct-q4f16_1-MLC',
        'SmolLM2-360M-Instruct-q4f32_1-MLC',
        'Llama-3.2-1B-Instruct-q4f16_1-MLC',
        'Llama-3.2-1B-Instruct-q4f32_1-MLC',
    ]) assert.ok(models.some(model => model.model_id === id), id);
    assert.ok(models.some(model => model.vram_required_MB < 1500));
    assert.ok(models.some(model => model.vram_required_MB >= 3000));
    assert.ok(models.every((model, index) => !index
        || (models[index - 1].vram_required_MB ?? Infinity) <= (model.vram_required_MB ?? Infinity)));
});

test('retains a previously selected compatible model even when excluded by the curated list', () => {
    const records = prebuiltAppConfig.model_list;
    const id = 'Llama-3.1-8B-Instruct-q4f16_1-MLC';
    assert.ok(!selectModels(records).some(model => model.model_id === id));
    assert.ok(selectModels(records, id).some(model => model.model_id === id));
    const embedding = records.find(record => record.model_type === 1);
    if (embedding) assert.ok(!selectModels(records, embedding.model_id).includes(embedding));
});
