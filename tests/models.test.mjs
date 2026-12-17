import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prebuiltAppConfig} from '@mlc-ai/web-llm';
import {selectModels, VISION_MODEL} from '../src/models.ts';

test('offers at most 20 models including the six existing Llama choices and vision', () => {
    const models = selectModels(prebuiltAppConfig.model_list);
    const ids = models.map(model => model.model_id);
    assert.equal(models.length, 20);
    for (const id of [
        VISION_MODEL,
        'SmolLM2-360M-Instruct-q4f16_1-MLC',
        'SmolLM2-360M-Instruct-q4f32_1-MLC',
        'Llama-3.2-1B-Instruct-q4f16_1-MLC',
        'Llama-3.2-1B-Instruct-q4f32_1-MLC',
        'Llama-3.2-3B-Instruct-q4f16_1-MLC',
        'Llama-3.2-3B-Instruct-q4f32_1-MLC',
        'Hermes-3-Llama-3.2-3B-q4f16_1-MLC',
        'Hermes-3-Llama-3.2-3B-q4f32_1-MLC',
    ]) assert.ok(ids.includes(id), id);
    assert.equal(models.filter(model => model.vram_required_MB <= 1500).length, 5);
    assert.ok(models.filter(model => model.vram_required_MB > 1500 && model.vram_required_MB <= 3000).length >= 9);
    assert.ok(models.filter(model => model.vram_required_MB > 3000).length >= 4);
    assert.ok(models.every((model, index) => !index
        || (models[index - 1].vram_required_MB ?? Infinity) <= (model.vram_required_MB ?? Infinity)));
});

test('retains a previously selected compatible model without exceeding the limit', () => {
    const records = prebuiltAppConfig.model_list;
    const id = 'Llama-3.1-8B-Instruct-q4f16_1-MLC';
    assert.ok(!selectModels(records).some(model => model.model_id === id));
    const models = selectModels(records, id);
    assert.equal(models.length, 20);
    assert.ok(models.some(model => model.model_id === id));
    assert.ok(models.some(model => model.model_id === VISION_MODEL));
    const embedding = records.find(record => record.model_type === 1);
    if (embedding) assert.ok(!selectModels(records, embedding.model_id).includes(embedding));
});
