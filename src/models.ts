import type {ModelRecord} from "@mlc-ai/web-llm";

export const VISION_MODEL = 'Phi-3.5-vision-instruct-q4f16_1-MLC';

const EXTRA_MODELS = new Set([
    'SmolLM2-360M-Instruct-q4f16_1-MLC',
    'SmolLM2-360M-Instruct-q4f32_1-MLC',
    'Llama-3.2-1B-Instruct-q4f16_1-MLC',
    'Llama-3.2-1B-Instruct-q4f32_1-MLC',
    'gemma3-1b-it-q4f16_1-MLC',
    'Qwen2.5-0.5B-Instruct-q4f16_1-MLC',
    'Qwen2.5-0.5B-Instruct-q4f32_1-MLC',
    'Qwen2.5-Coder-0.5B-Instruct-q4f16_1-MLC',
    'LFM2.5-1.2B-Instruct-q4f16_1-MLC',
    'LFM2.5-1.2B-Instruct-q4f32_1-MLC',
    'Phi-3.5-mini-instruct-q4f16_1-MLC',
    'Phi-3.5-mini-instruct-q4f32_1-MLC-1k',
    'Phi-4-mini-instruct-q4f16_1-MLC',
    'gemma-4-E2B-it-q4f16_1-MLC',
    'gemma-4-E2B-it-q4f32_1-MLC',
    'Qwen3-4B-q4f16_1-MLC',
    'Qwen3.5-4B-q4f16_1-MLC',
    VISION_MODEL,
]);

export function selectModels(records: ModelRecord[], selectedId?: string): ModelRecord[] {
    return records.filter(record => {
        const isLanguageModel = record.model_type === undefined || record.model_type === 0;
        const isQuantized = /-q4f(?:16|32)_1-MLC/.test(record.model_id);
        const eligible = record.model_id === VISION_MODEL || (isLanguageModel && isQuantized);
        const memory = record.vram_required_MB;
        return eligible && (EXTRA_MODELS.has(record.model_id) || record.model_id === selectedId
            || (memory !== undefined && memory >= 1500 && memory < 3000));
    }).sort((a, b) => (a.vram_required_MB ?? Infinity) - (b.vram_required_MB ?? Infinity)
        || a.model_id.localeCompare(b.model_id));
}
