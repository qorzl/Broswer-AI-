export async function isWebGPUok(): Promise<true | string> {
    if (!("gpu" in navigator)) {
        return 'WebGPU is NOT supported on this browser.';
    }

    let adapter: GPUAdapter | null;
    try {
        adapter = await navigator.gpu.requestAdapter();
    } catch (error) {
        return 'WebGPU adapter check failed: ' + (error instanceof Error ? error.message : String(error));
    }
    if (!adapter) {
        return 'WebGPU Adapter not found.';
    }

    if (!adapter.features.has('shader-f16')) {
        return 'WebGPU "shader-f16" feature is NOT supported on this device.';
    }

    try {
        const device = await adapter.requestDevice();
        try {
            const shaderModule = device.createShaderModule({code: '@compute @workgroup_size(1) fn main() {}'});
            const info = await shaderModule.getCompilationInfo();
            if (info.messages.some(msg => msg.type === 'error')) {
                return 'ShaderModule compilation errors:' + JSON.stringify(info.messages);
            }
            return true;
        } finally {
            device.destroy();
        }
    } catch (err) {
        return 'WebGPU device check failed: ' + (err instanceof Error ? err.message : String(err));
    }
}
