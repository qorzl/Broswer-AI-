import {defineConfig, type Plugin} from 'vite'
import react from '@vitejs/plugin-react'

const renameAppEntry: Plugin = {
    name: 'rename-app-entry',
    enforce: 'post',
    generateBundle(_options, bundle) {
        const appHtml = bundle['app.html']
        if (!appHtml) {
            throw new Error('Expected the app HTML entry to be included in the build')
        }
        appHtml.fileName = 'index.html'
        delete bundle['app.html']
        bundle['index.html'] = appHtml
    },
}

// https://vite.dev/config/
export default defineConfig({
    build: {
        outDir: 'docs',
        rollupOptions: {
            input: {
                index: 'app.html',
            },
        },
    },
    base: './',
    plugins: [react(), renameAppEntry],
})
