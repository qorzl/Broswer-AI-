import type {ModelRecord} from "@mlc-ai/web-llm";

export const VISION_MODEL = 'Phi-3.5-vision-instruct-q4f16_1-MLC';

const MODEL_IDS = [
    'SmolLM2-360M-Instruct-q4f16_1-MLC',
    'SmolLM2-360M-Instruct-q4f32_1-MLC',
    'Llama-3.2-1B-Instruct-q4f16_1-MLC',
    'Llama-3.2-1B-Instruct-q4f32_1-MLC',
    'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
    'Llama-3.2-3B-Instruct-q4f16_1-MLC',
    'Llama-3.2-3B-Instruct-q4f32_1-MLC',
    'Hermes-3-Llama-3.2-3B-q4f16_1-MLC',
    'Hermes-3-Llama-3.2-3B-q4f32_1-MLC',
    'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    'Qwen2.5-1.5B-Instruct-q4f32_1-MLC',
    'Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC',
    'Qwen2.5-Coder-1.5B-Instruct-q4f32_1-MLC',
    'gemma-2-2b-it-q4f16_1-MLC',
    'gemma-2-2b-it-q4f32_1-MLC',
    'Phi-3.5-mini-instruct-q4f16_1-MLC-1k',
    'Phi-4-mini-instruct-q4f16_1-MLC',
    'Qwen3-4B-q4f16_1-MLC',
    'Qwen3.5-4B-q4f16_1-MLC',
    VISION_MODEL,
];

export function selectModels(records: ModelRecord[], selectedId?: string): ModelRecord[] {
    const selected = records.find(record => record.model_id === selectedId
        && (record.model_type === undefined || record.model_type === 0)
        && /-q4f(?:16|32)_1-MLC/.test(record.model_id));
    const ids = new Set(MODEL_IDS);
    if (selected && !ids.has(selected.model_id)) {
        ids.delete('Qwen3.5-4B-q4f16_1-MLC');
        ids.add(selected.model_id);
    }
    return records.filter(record => ids.has(record.model_id))
        .sort((a, b) => (a.vram_required_MB ?? Infinity) - (b.vram_required_MB ?? Infinity)
            || a.model_id.localeCompare(b.model_id));
}
