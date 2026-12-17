# Browser LLM Demo Working with JavaScript and WebGPU

WebGPU is already supported in Chrome, Safari, Firefox, iOS (v26), and Android ([check](https://webgpureport.org))

**Demo, similar to ChatGPT:** https://andreinwald.github.io/browser-llm/

![Screenshot](./screenshot.png)

HackerNews discussion: https://news.ycombinator.com/item?id=44767775

- No need to use your OPENAI_API_KEY - it's a local model that runs on your device
- No network requests to any API
- No need to install any program
- No need to download files to your device (model is cached in browser via [CacheStorage](https://developer.mozilla.org/en-US/docs/Web/API/CacheStorage))
- Site will ask before downloading large files (LLM model) to browser cache
- Search up to 20 curated WebLLM models, including six Llama-based choices and smaller options for weaker GPUs. A previously selected compatible model remains available in place of another option. New users start with SmolLM2 360M (16-bit, or 32-bit if shader-f16 is unavailable). Actual memory and download sizes vary by device.
- Switch models using the button in the message bar. Phi 3.5 Vision can analyze attached images locally, but needs substantially more GPU memory. Other models show images as previews only.
- Text chat history is saved locally in the browser and shown in the sidebar; start, search, rename, reopen, or delete chats there. Images are not saved in history or exported. Clearing browser data removes saved chats.
- For a low-end Chromebook, try Llama 3.2 1B (16-bit, estimated 880 MB GPU memory) as a balance of size and capability, or its 32-bit variant if shader-f16 is unavailable (about 1.1 GB). If that fails or is too slow, try SmolLM2 360M. Compatibility and speed depend on the Chromebook and available memory.
- Hosted on GitHub Pages from this repo - secure, because you can see what you're running

## WebGPU Browser and OS Compatibility
<picture>
  <source type="image/webp" srcset="https://caniuse.bitsofco.de/image/webgpu.webp">
  <source type="image/png" srcset="https://caniuse.bitsofco.de/image/webgpu.png">
  <img src="https://caniuse.bitsofco.de/image/webgpu.jpg" alt="Data on support for the webgpu feature across the major browsers from caniuse.com">
</picture>