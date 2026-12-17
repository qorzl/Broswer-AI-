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
- Search WebLLM's built-in 4-bit language models, sorted by estimated GPU memory; smaller models are recommended for weaker GPUs. New users start with SmolLM2 360M (16-bit, or 32-bit if shader-f16 is unavailable). Actual memory and download sizes vary by device.
- Switch models in Settings. Phi 3.5 Vision can analyze attached images locally, but needs substantially more GPU memory. Other models show images as previews only.
- Text chat history is saved locally in the browser; use the history button to start, reopen, or delete chats. Images are not saved in history or exported. Clearing browser data removes saved chats.
- Hosted on GitHub Pages from this repo - secure, because you can see what you're running

## WebGPU Browser and OS Compatibility
<picture>
  <source type="image/webp" srcset="https://caniuse.bitsofco.de/image/webgpu.webp">
  <source type="image/png" srcset="https://caniuse.bitsofco.de/image/webgpu.png">
  <img src="https://caniuse.bitsofco.de/image/webgpu.jpg" alt="Data on support for the webgpu feature across the major browsers from caniuse.com">
</picture>