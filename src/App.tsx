import {downloadModel, getModels, interruptPrompt, readDownloadedModels, sendPrompt, VISION_MODEL} from "./LLM.ts";
import {useEffect, useRef, useState, type ChangeEvent} from "react";
import type {ModelRecord} from "@mlc-ai/web-llm";
import {useTypedDispatch, useTypedSelector} from "./redux/store.ts";
import {
    AppBar,
    Autocomplete,
    Box,
    Button,
    Checkbox,
    Chip,
    CssBaseline,
    Dialog,
    Divider,
    Drawer,
    FormControlLabel,
    IconButton,
    Paper,
    Slider,
    TextField,
    ThemeProvider,
    Toolbar,
    Typography,
    createTheme,
    LinearProgress
} from "@mui/material";
import {AddPhotoAlternate, ArrowUpward, Bolt, ContentCopy, Download, Lock, Memory, AutoAwesome, Settings, WifiOff, Close, DeleteOutline, Stop, Add, EditOutlined} from "@mui/icons-material";
import Markdown from "react-markdown";
import {setCriticalError, setMessageHistory} from "./redux/llmSlice.ts";
import {isWebGPUok} from "./CheckWebGPU.ts";
import {filterChats, messageText, readChats, renameChat, saveChat, writeChats, type SavedChat} from "./chatHistory.ts";

const DEFAULT_MODEL = 'SmolLM2-360M-Instruct-q4f16_1-MLC';
const PREVIOUS_DEFAULT_MODEL = 'Llama-3.2-1B-Instruct-q4f16_1-MLC';
const SELECTED_MODEL_KEY = 'selected_model';

function formatSize(mb: number): string {
    return mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`;
}

function modelLabel(model: ModelRecord): string {
    const label = model.model_id.replace('-q4f16_1-MLC', ' (16-bit)')
        .replace('-q4f32_1-MLC', ' (32-bit)').replace(/-1k$/, ' · 1k context');
    return model.model_id === VISION_MODEL ? `${label} · image analysis` : label;
}

function needsF16(model: ModelRecord): boolean {
    return model.model_id.includes('-q4f16_') || !!model.required_features?.includes('shader-f16');
}

function modelGroup(model: ModelRecord): string {
    const mb = model.vram_required_MB;
    return mb === undefined || mb > 3000 ? 'Larger / advanced'
        : mb <= 1500 ? 'Lowest memory (up to 1.5 GB)' : 'Moderate memory (1.5–3 GB)';
}
const APPEARANCE_STORAGE_KEY = 'browserllm_appearance';
const DISCLAIMER_STORAGE_KEY = 'browserllm_disclaimer_hidden';
const DEFAULT_APPEARANCE = {
    background: '#0a0c10',
    userBubble: '#7668ff',
    assistantBubble: '#15181f',
    messageText: '#f7f8fa',
};
const APPEARANCE_PRESETS = [
    {name: 'Violet', colors: DEFAULT_APPEARANCE},
    {
        name: 'Ocean',
        colors: {background: '#07151c', userBubble: '#168aad', assistantBubble: '#10232c', messageText: '#ecfaff'},
    },
    {
        name: 'Forest',
        colors: {background: '#0b1711', userBubble: '#39885b', assistantBubble: '#16231a', messageText: '#f0fff4'},
    },
    {
        name: 'Warm',
        colors: {background: '#1a1210', userBubble: '#bd684b', assistantBubble: '#291c18', messageText: '#fff5ee'},
    },
];
type Appearance = {
    background: string;
    userBubble: string;
    assistantBubble: string;
    messageText: string;
};
type ImagePreview = {
    id: string;
    name: string;
    url: string;
    file: File;
    analyzed: boolean;
};

function readAppearance(): Appearance {
    const stored = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!stored) return DEFAULT_APPEARANCE;

    try {
        const parsed: unknown = JSON.parse(stored);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new TypeError('Saved appearance settings are not an object');
        }
        return Object.fromEntries(
            Object.keys(DEFAULT_APPEARANCE).map((key) => {
                const color = (parsed as Record<string, unknown>)[key];
                return [
                    key,
                    typeof color === 'string' && /^#[\da-f]{6}$/i.test(color)
                        ? color
                        : DEFAULT_APPEARANCE[key as keyof Appearance],
                ];
            }),
        ) as Appearance;
    } catch (error) {
        console.error('Could not read saved appearance settings:', error);
        return DEFAULT_APPEARANCE;
    }
}

function readNumericSetting(key: string, fallback: number, min: number, max: number): number {
    const stored = localStorage.getItem(key);
    if (stored === null) return fallback;
    const value = Number(stored);
    return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function App() {
    const {downloadStatus, messageHistory, criticalError} = useTypedSelector(state => state.llm);
    const dispatch = useTypedDispatch();
    const [inputValue, setInputValue] = useState('');
    const [pendingImages, setPendingImages] = useState<ImagePreview[]>([]);
    const [imagesByMessage, setImagesByMessage] = useState<Record<number, ImagePreview[]>>({});
    const [isGenerating, setIsGenerating] = useState(false);
    const [conversationFeedback, setConversationFeedback] = useState('');
    const [selectedModel, setSelectedModel] = useState(() => localStorage.getItem(SELECTED_MODEL_KEY)
        ?? (readDownloadedModels().includes(PREVIOUS_DEFAULT_MODEL) ? PREVIOUS_DEFAULT_MODEL : DEFAULT_MODEL));
    const [models, setModels] = useState<ModelRecord[]>([]);
    const [supportsF16, setSupportsF16] = useState<boolean | null>(null);
    const [isLoadingModel, setIsLoadingModel] = useState(true);
    const modelInfo = models.find(model => model.model_id === selectedModel);
    const [loadFinished, setLoadFinished] = useState(false);
    const [modelDialogOpen, setModelDialogOpen] = useState(false);
    const [draftModel, setDraftModel] = useState('');
    const modelLoadingRef = useRef(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [historyState] = useState(() => {
        try {
            return {chats: readChats(localStorage), error: ''};
        } catch (error) {
            console.error('Could not read chat history:', error);
            return {chats: [] as SavedChat[], error: 'Could not read saved chats. History will not be overwritten.'};
        }
    });
    const [chats, setChats] = useState(historyState.chats);
    const [historyError, setHistoryError] = useState(historyState.error);
    const [activeChatId, setActiveChatId] = useState<string | null>(null);
    const [chatSearch, setChatSearch] = useState('');
    const [renamingChat, setRenamingChat] = useState<SavedChat | null>(null);
    const [chatName, setChatName] = useState('');
    const [renameError, setRenameError] = useState('');
    const [offlineInfoOpen, setOfflineInfoOpen] = useState(false);
    const [disclaimerOpen, setDisclaimerOpen] = useState(
        () => localStorage.getItem(DISCLAIMER_STORAGE_KEY) !== 'true',
    );
    const [dontShowDisclaimer, setDontShowDisclaimer] = useState(
        () => localStorage.getItem(DISCLAIMER_STORAGE_KEY) === 'true',
    );
    const [responseLength, setResponseLength] = useState(
        () => readNumericSetting('response_length', 1000, 256, 2048),
    );
    const responseLimit = modelInfo?.overrides?.context_window_size
        ? Math.min(2048, Math.max(256, Math.floor(modelInfo.overrides.context_window_size / 2)))
        : 2048;
    const effectiveResponseLength = Math.min(responseLength, responseLimit);
    const [responseTemperature, setResponseTemperature] = useState(
        () => readNumericSetting('response_temperature', 0.7, 0, 1.5),
    );
    const [chatFontSize, setChatFontSize] = useState(
        () => readNumericSetting('chat_font_size', 15, 12, 20),
    );
    const [appearance, setAppearance] = useState<Appearance>(readAppearance);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const imageUrlsRef = useRef(new Set<string>());
    const chatsRef = useRef(chats);
    const activeChatRef = useRef(activeChatId);
    const messagesRef = useRef(messageHistory);
    activeChatRef.current = activeChatId;
    messagesRef.current = messageHistory;

    function updateChats(next: SavedChat[]) {
        chatsRef.current = next;
        setChats(next);
        if (historyState.error) return;
        try {
            writeChats(localStorage, next);
            setHistoryError('');
        } catch (error) {
            console.error('Could not save chat history:', error);
            setHistoryError('Could not save chats on this device. Storage may be full or unavailable.');
        }
    }

    function flushChat() {
        if (activeChatRef.current) {
            updateChats(saveChat(chatsRef.current, activeChatRef.current, messagesRef.current));
        }
    }

    useEffect(() => {
        localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(appearance));
        document.documentElement.style.setProperty('--app-background-color', appearance.background);
    }, [appearance]);

    useEffect(() => {
        localStorage.setItem('response_length', String(responseLength));
    }, [responseLength]);

    useEffect(() => {
        localStorage.setItem('response_temperature', String(responseTemperature));
    }, [responseTemperature]);

    useEffect(() => {
        localStorage.setItem('chat_font_size', String(chatFontSize));
    }, [chatFontSize]);

    useEffect(() => {
        async function initialize() {
            try {
                const result = await isWebGPUok();
                if (result !== true) throw new Error('WebGPU error: ' + result);
                if (!('caches' in window)) throw new Error('Cache API is not supported in your browser');
                const adapter = await navigator.gpu.requestAdapter();
                if (!adapter) throw new Error('WebGPU adapter not found');
                const f16 = adapter.features.has('shader-f16');
                setSupportsF16(f16);
                const catalog = await getModels(selectedModel);
                if (!catalog.length) throw new Error('No compatible model choices were found.');
                setModels(catalog);
                const requested = catalog.find(model => model.model_id === selectedModel);
                const initial = requested && (f16 || !needsF16(requested))
                    ? requested
                    : catalog.find(model => f16 || !needsF16(model));
                if (!initial) throw new Error('No models support this GPU.');
                setSelectedModel(initial.model_id);
            } catch (error) {
                console.error('Could not initialize model selection:', error);
                dispatch(setCriticalError(error instanceof Error ? error.message : String(error)));
            } finally {
                setIsLoadingModel(false);
            }
        }
        void initialize();
    }, []);

    useEffect(() => {
        if (!activeChatId) return;
        const timer = window.setTimeout(flushChat, 800);
        return () => window.clearTimeout(timer);
    }, [activeChatId, messageHistory]);

    useEffect(() => {
        const saveBeforeLeaving = () => flushChat();
        window.addEventListener('beforeunload', saveBeforeLeaving);
        return () => window.removeEventListener('beforeunload', saveBeforeLeaving);
    }, []);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({behavior: 'smooth'});
    }, [messageHistory]);

    useEffect(() => () => {
        imageUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    }, []);

    function reportGenerationError(error: unknown) {
        console.error(error);
        dispatch(setCriticalError(error instanceof Error ? error.message : String(error)));
    }

    function addImages(event: ChangeEvent<HTMLInputElement>) {
        const files = Array.from(event.currentTarget.files ?? [])
            .filter(file => file.type.startsWith('image/'));
        const previews = files.map(file => {
            const url = URL.createObjectURL(file);
            imageUrlsRef.current.add(url);
            return {id: url, name: file.name, url, file, analyzed: selectedModel === VISION_MODEL};
        });
        setPendingImages(current => [...current, ...previews]);
        event.currentTarget.value = '';
    }

    function removePendingImage(image: ImagePreview) {
        URL.revokeObjectURL(image.url);
        imageUrlsRef.current.delete(image.url);
        setPendingImages(current => current.filter(item => item.id !== image.id));
    }

    function clearPreviews() {
        imageUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
        imageUrlsRef.current.clear();
        setPendingImages([]);
        setImagesByMessage({});
        setConversationFeedback('');
    }

    function clearConversation() {
        if (activeChatRef.current) {
            updateChats(chatsRef.current.filter(chat => chat.id !== activeChatRef.current));
        }
        activeChatRef.current = null;
        setActiveChatId(null);
        clearPreviews();
        dispatch(setMessageHistory([]));
    }

    function newChat() {
        flushChat();
        activeChatRef.current = null;
        setActiveChatId(null);
        clearPreviews();
        dispatch(setMessageHistory([]));
    }

    function openChat(chat: SavedChat) {
        flushChat();
        clearPreviews();
        activeChatRef.current = chat.id;
        setActiveChatId(chat.id);
        dispatch(setMessageHistory(chat.messages));
    }

    function deleteChat(chat: SavedChat) {
        if (!window.confirm(`Delete "${chat.title}"?`)) return;
        if (activeChatRef.current === chat.id) {
            clearConversation();
        } else {
            flushChat();
            updateChats(chatsRef.current.filter(item => item.id !== chat.id));
        }
    }

    function startRename(chat: SavedChat) {
        flushChat();
        setRenamingChat(chat);
        setChatName(chat.title);
        setRenameError('');
    }

    function submitRename(event: {preventDefault: () => void}) {
        event.preventDefault();
        if (!renamingChat) return;
        if (!chatName.trim()) {
            setRenameError('Enter a chat name.');
            return;
        }
        updateChats(renameChat(chatsRef.current, renamingChat.id, chatName));
        setRenamingChat(null);
    }

    async function loadSelectedModel(id = selectedModel) {
        const target = models.find(model => model.model_id === id);
        if (modelLoadingRef.current || isLoadingModel || !target || (supportsF16 === false && needsF16(target))) return;
        modelLoadingRef.current = true;
        setIsLoadingModel(true);
        setLoadFinished(false);
        dispatch(setCriticalError(false));
        try {
            const loaded = await downloadModel(id);
            setLoadFinished(loaded);
            if (loaded) {
                setSelectedModel(id);
                setModelDialogOpen(false);
                localStorage.setItem(SELECTED_MODEL_KEY, id);
            }
        } catch (error) {
            reportGenerationError(error);
        } finally {
            modelLoadingRef.current = false;
            setIsLoadingModel(false);
        }
    }

    function changeModel() {
        if (isLoadingModel || isGenerating) return;
        dispatch(setCriticalError(false));
        setDraftModel(selectedModel);
        setModelDialogOpen(true);
    }

    function modelPicker(value: string, onSelect: (id: string) => void) {
        const current = models.find(model => model.model_id === value);
        if (!current) return null;
        return (
            <Autocomplete
                fullWidth
                options={models}
                value={current}
                disableClearable
                groupBy={modelGroup}
                getOptionLabel={model => `${modelLabel(model)}${model.vram_required_MB ? ` · ~${formatSize(Math.ceil(model.vram_required_MB))} GPU memory` : ''}`}
                getOptionDisabled={model => supportsF16 === false && needsF16(model)}
                isOptionEqualToValue={(a, b) => a.model_id === b.model_id}
                onChange={(_, model) => {
                    onSelect(model.model_id);
                    dispatch(setCriticalError(false));
                }}
                renderInput={params => <TextField {...params} label="Search models" />}
                sx={{mb: 0.5, '& .MuiOutlinedInput-root': {borderRadius: '10px', bgcolor: '#15181f'}}}
            />
        );
    }

    function getConversationMarkdown() {
        return messageHistory
            .filter(message => message.role === 'user' || message.role === 'assistant')
            .map(message => {
                const speaker = message.role === 'assistant' ? 'Assistant' : 'You';
                const content = messageText(message);
                return `## ${speaker}\n\n${content}`;
            })
            .join('\n\n');
    }

    async function copyConversation() {
        try {
            await navigator.clipboard.writeText(getConversationMarkdown());
            setConversationFeedback('Conversation copied to clipboard.');
        } catch (error) {
            console.error('Could not copy the conversation:', error);
            setConversationFeedback('Could not access the clipboard. Check browser permissions.');
        }
    }

    function downloadConversation() {
        const url = URL.createObjectURL(
            new Blob([getConversationMarkdown()], {type: 'text/markdown;charset=utf-8'}),
        );
        try {
            const link = document.createElement('a');
            link.href = url;
            link.download = `browserllm-chat-${new Date().toISOString().slice(0, 10)}.md`;
            link.click();
            setConversationFeedback('Conversation downloaded as Markdown.');
        } catch (error) {
            console.error('Could not download the conversation:', error);
            setConversationFeedback('Could not download the conversation.');
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    function submitPrompt(e: { preventDefault: () => void; }) {
        e.preventDefault();
        if (!inputValue.trim() || !loadFinished || isGenerating) return;
        if (!activeChatRef.current) {
            const id = crypto.randomUUID();
            activeChatRef.current = id;
            setActiveChatId(id);
        }
        if (pendingImages.length) {
            setImagesByMessage(current => ({...current, [messageHistory.length]: pendingImages.map(image => ({
                ...image, analyzed: selectedModel === VISION_MODEL,
            }))}));
            setPendingImages([]);
        }
        setIsGenerating(true);
        const images = selectedModel === VISION_MODEL ? pendingImages.map(image => image.file) : [];
        sendPrompt(inputValue.trim(), effectiveResponseLength, responseTemperature, images)
            .catch(reportGenerationError)
            .finally(() => setIsGenerating(false));
        setInputValue('');
    }

    function stopGeneration() {
        void interruptPrompt().catch(reportGenerationError);
    }

    return (
        <ThemeProvider theme={darkTheme}>
            <CssBaseline/>
            <Box sx={{
                height: '100dvh',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                bgcolor: appearance.background,
            }}>
            <AppBar
                position="static"
                elevation={0}
                sx={{
                    height: 64,
                    bgcolor: 'rgba(10, 12, 16, 0.82)',
                    borderBottom: '1px solid',
                    borderColor: 'rgba(255,255,255,0.07)',
                    backdropFilter: 'blur(16px)',
                }}
            >
                <Toolbar sx={{
                    width: '100%',
                    maxWidth: 'none',
                    minHeight: '64px !important',
                    px: {xs: 2, sm: 3},
                }}>
                    <Box sx={{display: 'flex', alignItems: 'center', gap: 1.25, flexGrow: 1}}>
                        <Box sx={{
                            width: 34,
                            height: 34,
                            borderRadius: '10px',
                            display: 'grid',
                            placeItems: 'center',
                            background: 'linear-gradient(135deg, #7c6cff 0%, #4d7cff 55%, #57c7ff 100%)',
                            boxShadow: '0 8px 24px rgba(96, 111, 255, 0.25)',
                        }}>
                            <AutoAwesome sx={{fontSize: 19, color: '#fff'}}/>
                        </Box>
                        <Box>
                            <Typography sx={{fontSize: 14, fontWeight: 750, lineHeight: 1.1, letterSpacing: '-0.01em'}}>
                                BrowserLLM
                            </Typography>
                            <Typography sx={{fontSize: 11, color: 'text.secondary', mt: 0.35}}>
                                {modelInfo ? modelLabel(modelInfo) : 'Choose a model'}
                            </Typography>
                        </Box>
                    </Box>
                    <Chip
                        size="small"
                        icon={<Lock sx={{'&.MuiChip-icon': {fontSize: '14px !important'}}}/>}
                        label={loadFinished ? 'Local' : 'Private'}
                        sx={{
                            height: 28,
                            borderRadius: '8px',
                            bgcolor: 'rgba(255,255,255,0.06)',
                            border: '1px solid rgba(255,255,255,0.08)',
                            color: 'text.secondary',
                            '& .MuiChip-label': {px: 1, fontSize: 12, fontWeight: 600},
                        }}
                    />
                    <Button
                        aria-label="Learn how offline AI works"
                        onClick={() => setOfflineInfoOpen(true)}
                        startIcon={<WifiOff sx={{fontSize: '16px !important'}}/>}
                        sx={{
                            ml: 1,
                            minWidth: {xs: 36, sm: 'auto'},
                            height: 36,
                            px: {xs: 1, sm: 1.5},
                            borderRadius: '10px',
                            color: '#b7b2ff',
                            border: '1px solid rgba(158,150,255,0.2)',
                            bgcolor: 'rgba(124,108,255,0.07)',
                            textTransform: 'none',
                            fontSize: 12,
                            fontWeight: 650,
                            '&:hover': {bgcolor: 'rgba(124,108,255,0.13)'},
                            '& .MuiButton-startIcon': {mr: {xs: 0, sm: 0.75}, ml: 0},
                        }}
                    >
                        <Box component="span" sx={{display: {xs: 'none', sm: 'inline'}}}>Works offline</Box>
                        <Box component="span" sx={{display: {xs: 'inline', sm: 'none'}}}>Offline</Box>
                    </Button>
                    <IconButton
                        aria-label="Open settings"
                        onClick={() => setSettingsOpen(true)}
                        sx={{
                            ml: 0.75,
                            width: 36,
                            height: 36,
                            borderRadius: '10px',
                            color: 'text.secondary',
                            border: '1px solid rgba(255,255,255,0.08)',
                            bgcolor: 'rgba(255,255,255,0.04)',
                            '&:hover': {bgcolor: 'rgba(255,255,255,0.08)', color: 'text.primary'},
                        }}
                    >
                        <Settings sx={{fontSize: 19}}/>
                    </IconButton>
                </Toolbar>
            </AppBar>

            <Box sx={{display: 'flex', flexGrow: 1, minHeight: 0, minWidth: 0}}>
            <Box
                component="aside"
                aria-label="Chat history"
                sx={{
                    width: {xs: 120, sm: 220, md: 260},
                    flexShrink: 0,
                    minHeight: 0,
                    overflowY: 'auto',
                    p: {xs: 1, sm: 2},
                    bgcolor: '#101219',
                    borderRight: '1px solid rgba(255,255,255,0.07)',
                }}
            >
                <Typography sx={{fontSize: {xs: 13, sm: 16}, fontWeight: 750, mb: 1.5}}>Chat history</Typography>
                <Button fullWidth variant="contained" startIcon={<Add/>} disabled={isGenerating}
                        onClick={newChat} sx={{mb: 2, px: 0.5, textTransform: 'none', fontSize: {xs: 11, sm: 13}}}>
                    New chat
                </Button>
                <TextField
                    fullWidth
                    size="small"
                    label="Search chats"
                    value={chatSearch}
                    onChange={event => setChatSearch(event.target.value)}
                    sx={{mb: 1.5}}
                />
                <Typography sx={{display: {xs: 'none', sm: 'block'}, fontSize: 12, color: 'text.secondary', mb: 2}}>
                    Text chats are saved in this browser. Images are not saved. Clearing browser data removes history.
                </Typography>
                {historyError && <Typography role="alert" sx={{fontSize: 12, color: '#ffb74d', mb: 1}}>{historyError}</Typography>}
                {!chats.length && <Typography sx={{fontSize: 12, color: 'text.secondary'}}>No saved chats yet.</Typography>}
                {chats.length > 0 && filterChats(chats, chatSearch).length === 0 && (
                    <Typography sx={{fontSize: 12, color: 'text.secondary'}}>No matching chats.</Typography>
                )}
                {filterChats(chats, chatSearch).map(chat => (
                    <Box key={chat.id} sx={{display: 'flex', alignItems: 'center', mb: 0.5, flexWrap: {xs: 'wrap', sm: 'nowrap'}}}>
                        <Button
                            disabled={isGenerating}
                            onClick={() => openChat(chat)}
                            aria-current={chat.id === activeChatId ? 'page' : undefined}
                            sx={{flex: 1, minWidth: 0, px: {xs: 0.5, sm: 1}, justifyContent: 'flex-start', textTransform: 'none',
                                fontSize: {xs: 11, sm: 13}, color: chat.id === activeChatId ? '#b7b2ff' : 'text.primary'}}
                        >
                            <Box sx={{overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{chat.title}</Box>
                        </Button>
                        <IconButton aria-label={`Rename ${chat.title}`} disabled={isGenerating} onClick={() => startRename(chat)}
                                    sx={{p: {xs: 0.5, sm: 1}}}>
                            <EditOutlined fontSize="small"/>
                        </IconButton>
                        <IconButton aria-label={`Delete ${chat.title}`} disabled={isGenerating} onClick={() => deleteChat(chat)}
                                    sx={{p: {xs: 0.5, sm: 1}}}>
                            <DeleteOutline fontSize="small"/>
                        </IconButton>
                    </Box>
                ))}
            </Box>
            <Box component="main" sx={{
                display: 'flex',
                flexDirection: 'column',
                flexGrow: 1,
                minHeight: 0,
                minWidth: 0,
            }}>
                <Box sx={{
                    flexGrow: 1,
                    minHeight: 0,
                    overflowY: 'auto',
                    width: '100%',
                }}>
                    <Box sx={{
                        width: '100%',
                        maxWidth: '760px',
                        mx: 'auto',
                        px: {xs: 2, sm: 3, lg: 4},
                        py: messageHistory.length ? {xs: 2.5, sm: 4} : 0,
                        minHeight: messageHistory.length ? '100%' : 'auto',
                    }}>
                    {criticalError && (
                        <Paper sx={{
                            mt: 3,
                            p: 2,
                            borderRadius: '14px',
                            border: '1px solid',
                            borderColor: 'error.dark',
                            bgcolor: 'rgba(244,67,54,0.08)',
                        }}>
                            <Typography color="error" sx={{fontSize: 13, lineHeight: 1.6}}>{criticalError}</Typography>
                            <Button size="small" onClick={() => dispatch(setCriticalError(false))}>Dismiss</Button>
                        </Paper>
                    )}
                    {historyError && (
                        <Typography role="alert" sx={{mt: 2, color: '#ffb74d', fontSize: 13}}>
                            {historyError}
                        </Typography>
                    )}

                    {!loadFinished && (
                        <Paper className="setup-card" sx={{
                            width: '100%',
                            maxWidth: '520px',
                            mx: 'auto',
                            mt: {xs: 3, sm: 7},
                            p: {xs: 2.5, sm: 3},
                            borderRadius: '18px',
                            bgcolor: 'rgba(255,255,255,0.045)',
                            border: '1px solid rgba(255,255,255,0.08)',
                            boxShadow: '0 24px 70px rgba(0,0,0,0.24)',
                        }}>
                            <Box sx={{display: 'flex', alignItems: 'center', gap: 1.5, mb: 2}}>
                                <Box sx={{
                                    width: 42,
                                    height: 42,
                                    borderRadius: '12px',
                                    display: 'grid',
                                    placeItems: 'center',
                                    bgcolor: 'rgba(124,108,255,0.12)',
                                    color: '#9e96ff',
                                }}>
                                    {isLoadingModel ? <Memory/> : <Download/>}
                                </Box>
                                <Box sx={{flexGrow: 1}}>
                                    <Typography sx={{fontSize: 15, fontWeight: 700}}>Set up local AI</Typography>
                                    <Typography sx={{fontSize: 12, color: 'text.secondary', mt: 0.25}}>
                                        {downloadStatus === 'waiting'
                                            ? 'Choose a model to download and run locally'
                                            : downloadStatus}
                                    </Typography>
                                </Box>
                            </Box>
                            {!isLoadingModel && modelInfo && (
                                <Box sx={{mb: 2}}>
                                    {modelPicker(selectedModel, setSelectedModel)}
                                    <Typography sx={{fontSize: 12, color: 'text.secondary', mt: 1}}>
                                        GPU memory is an estimate, not the download size. Smaller models generally run faster; actual requirements vary. The first download may be large.
                                    </Typography>
                                    <Typography sx={{fontSize: 12, color: 'text.secondary', mt: 1}}>
                                        For a low-end Chromebook, try Llama 3.2 1B (about 880 MB with 16-bit, or 1.1 GB with 32-bit). If it is too slow or fails to load, try SmolLM2 360M. Compatibility varies by device.
                                    </Typography>
                                    {supportsF16 === false && (
                                        <Typography sx={{fontSize: 12, color: '#ffb74d', mt: 1}}>
                                            This GPU lacks shader-f16. Choose a 32-bit model; 16-bit models are disabled.
                                        </Typography>
                                    )}
                                </Box>
                            )}
                            {isLoadingModel && (
                                <LinearProgress
                                    sx={{
                                        mb: 2,
                                        height: 5,
                                        borderRadius: 99,
                                        bgcolor: 'rgba(255,255,255,0.07)',
                                        '& .MuiLinearProgress-bar': {
                                            borderRadius: 99,
                                            background: 'linear-gradient(90deg, #7c6cff, #57c7ff)',
                                        },
                                    }}
                                />
                            )}
                            {!isLoadingModel && modelInfo && (
                                <Button
                                    fullWidth
                                    variant="contained"
                                    startIcon={<Download sx={{fontSize: '18px !important'}}/>}
                                    onClick={() => void loadSelectedModel()}
                                    sx={{
                                        height: 44,
                                        borderRadius: '11px',
                                        bgcolor: '#7668ff',
                                        boxShadow: '0 10px 30px rgba(118,104,255,0.22)',
                                        textTransform: 'none',
                                        fontWeight: 700,
                                        '&:hover': {bgcolor: '#867aff'},
                                    }}
                                >
                                    Load model (download if needed)
                                </Button>
                            )}
                            <Box sx={{display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75, mt: 1.5}}>
                                <Bolt sx={{fontSize: 14, color: 'text.secondary'}}/>
                                <Typography sx={{fontSize: 11, color: 'text.secondary'}}>
                                    Runs privately in your browser
                                </Typography>
                            </Box>
                        </Paper>
                    )}

                    {loadFinished && messageHistory.length === 0 && (
                        <Box sx={{
                            minHeight: 'calc(100dvh - 150px)',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            textAlign: 'center',
                        }}>
                            <Box sx={{
                                width: 52,
                                height: 52,
                                borderRadius: '16px',
                                display: 'grid',
                                placeItems: 'center',
                                background: 'linear-gradient(135deg, #7c6cff 0%, #4d7cff 55%, #57c7ff 100%)',
                                boxShadow: '0 16px 44px rgba(96,111,255,0.24)',
                                mb: 2,
                            }}>
                                <AutoAwesome sx={{color: '#fff', fontSize: 24}}/>
                            </Box>
                            <Typography sx={{fontSize: {xs: 24, sm: 30}, fontWeight: 730, letterSpacing: '-0.035em', mb: 0.75}}>
                                What can I help with?
                            </Typography>
                            <Typography sx={{fontSize: 14, color: 'text.secondary', mb: 3}}>
                                Ask a question or get help with a project.
                            </Typography>
                            <Typography sx={{
                                maxWidth: 560,
                                px: 2,
                                fontSize: 12,
                                lineHeight: 1.65,
                                color: 'rgba(255,255,255,0.38)',
                            }}>
                                This experimental AI can make mistakes. Verify important information and use your own judgment.
                            </Typography>
                        </Box>
                    )}

                    {messageHistory.length > 0 && <Box sx={{display: 'flex', flexDirection: 'column', gap: 2.5}}>
                        {messageHistory.map((message, i) => (
                            <Paper
                                key={i}
                                elevation={0}
                                sx={{
                                    px: {xs: 2, sm: 2.5},
                                    py: 1.75,
                                    maxWidth: message.role === 'user' ? '82%' : '100%',
                                    alignSelf: message.role === 'user' ? 'flex-end' : 'stretch',
                                    borderRadius: message.role === 'user' ? '16px 16px 4px 16px' : '14px',
                                    bgcolor: message.role === 'user' ? appearance.userBubble : appearance.assistantBubble,
                                    border: message.role === 'assistant' ? '1px solid rgba(255,255,255,0.07)' : 'none',
                                    color: appearance.messageText,
                                    fontSize: `${chatFontSize}px`,
                                    '& p': {m: 0, lineHeight: 1.7},
                                    '& p + p': {mt: 1.25},
                                    '& li': {lineHeight: 1.7},
                                    '& pre': {
                                        overflowX: 'auto',
                                        p: 2,
                                        borderRadius: '10px',
                                        bgcolor: '#090b10',
                                        border: '1px solid rgba(255,255,255,0.07)',
                                    },
                                }}
                            >
                                {imagesByMessage[i]?.length > 0 && (
                                    <Box sx={{display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1, mb: message.content ? 1.25 : 0}}>
                                        {imagesByMessage[i].map(image => (
                                            <Box
                                                key={image.id}
                                                component="img"
                                                src={image.url}
                                                alt={image.analyzed ? image.name : `${image.name} (preview only; not analyzed by the model)`}
                                                sx={{display: 'block', maxWidth: '100%', maxHeight: 280, borderRadius: '10px', objectFit: 'cover'}}
                                            />
                                        ))}
                                    </Box>
                                )}
                                <Markdown>{messageText(message)}</Markdown>
                            </Paper>
                        ))}
                        <div ref={messagesEndRef}/>
                    </Box>}
                    </Box>
                </Box>

                {!criticalError && (
                    <Box sx={{
                        flexShrink: 0,
                        px: {xs: 2, sm: 3},
                        pt: 1.25,
                        pb: 'max(12px, env(safe-area-inset-bottom))',
                        background: 'linear-gradient(180deg, rgba(10,12,16,0) 0%, #0a0c10 28%)',
                        transition: 'opacity 160ms ease',
                        opacity: loadFinished ? 1 : 0,
                        pointerEvents: loadFinished ? 'auto' : 'none',
                    }}>
                        {pendingImages.length > 0 && (
                            <Box sx={{mx: 'auto', mb: 1, width: '100%', maxWidth: '900px'}}>
                                <Typography sx={{mb: 0.75, fontSize: 11, color: 'text.secondary'}}>
                                    {selectedModel === VISION_MODEL
                                        ? 'Images will be analyzed locally. Images are not saved in chat history.'
                                        : 'Image previews only — the selected model does not analyze them.'}
                                </Typography>
                                <Box sx={{display: 'flex', gap: 1, overflowX: 'auto'}}>
                                    {pendingImages.map(image => (
                                        <Box key={image.id} sx={{position: 'relative', flex: '0 0 auto'}}>
                                            <Box
                                                component="img"
                                                src={image.url}
                                                alt={image.name}
                                                sx={{display: 'block', width: 76, height: 64, borderRadius: '9px', objectFit: 'cover'}}
                                            />
                                            <IconButton
                                                type="button"
                                                aria-label={`Remove ${image.name}`}
                                                onClick={() => removePendingImage(image)}
                                                sx={{position: 'absolute', top: 2, right: 2, width: 22, height: 22, bgcolor: 'rgba(0,0,0,0.7)', color: '#fff', '&:hover': {bgcolor: 'rgba(0,0,0,0.9)'}}}
                                            >
                                                <Close sx={{fontSize: 14}}/>
                                            </IconButton>
                                        </Box>
                                    ))}
                                </Box>
                            </Box>
                        )}
                        <Paper component="form" onSubmit={submitPrompt}
                               elevation={0}
                               sx={{
                                   p: {xs: '7px', sm: '10px 10px 10px 16px'},
                                   display: 'flex',
                                   alignItems: 'center',
                                   flexWrap: {xs: 'wrap', sm: 'nowrap'},
                                   gap: {xs: 0.5, sm: 1},
                                   mx: 'auto',
                                   width: '100%',
                                   maxWidth: '900px',
                                   minHeight: 68,
                                   borderRadius: '16px',
                                   bgcolor: 'rgba(255,255,255,0.055)',
                                   border: '1px solid rgba(255,255,255,0.09)',
                                   boxShadow: '0 12px 40px rgba(0,0,0,0.22)',
                                   '&:focus-within': {
                                       borderColor: 'rgba(124,108,255,0.55)',
                                       boxShadow: '0 12px 40px rgba(0,0,0,0.22), 0 0 0 3px rgba(124,108,255,0.08)',
                                   },
                               }}>
                            <input
                                ref={imageInputRef}
                                type="file"
                                accept="image/*"
                                multiple
                                onChange={addImages}
                                style={{display: 'none'}}
                            />
                            <IconButton
                                type="button"
                                aria-label="Add images"
                                onClick={() => imageInputRef.current?.click()}
                                sx={{width: 38, height: 38, color: 'text.secondary', '&:hover': {color: '#aaa2ff', bgcolor: 'rgba(124,108,255,0.1)'}}}
                            >
                                <AddPhotoAlternate sx={{fontSize: 20}}/>
                            </IconButton>
                            <Button
                                type="button"
                                aria-label="Change model"
                                disabled={!loadFinished || isGenerating || isLoadingModel}
                                onClick={changeModel}
                                startIcon={<Memory/>}
                                sx={{
                                    flexShrink: 0,
                                    minWidth: {xs: 38, sm: 'auto'},
                                    px: {xs: 1, sm: 1.5},
                                    color: '#b7b2ff',
                                    border: '1px solid rgba(158,150,255,0.2)',
                                    borderRadius: '10px',
                                    textTransform: 'none',
                                    '& .MuiButton-startIcon': {mr: {xs: 0, sm: 0.75}, ml: 0},
                                }}
                            >
                                <Box component="span" sx={{display: {xs: 'none', sm: 'inline'}, whiteSpace: 'nowrap'}}>Change model</Box>
                            </Button>
                            <TextField
                                fullWidth
                                variant="standard"
                                value={inputValue}
                                onChange={(e) => setInputValue(e.target.value)}
                                placeholder="Message BrowserLLM"
                                disabled={!loadFinished}
                                sx={{flex: '1 1 80px', minWidth: 0}}
                                InputProps={{disableUnderline: true}}
                            />
                            <Divider orientation="vertical" flexItem sx={{mx: 1, display: {xs: 'none', sm: 'block'}}}/>
                            <IconButton
                                type={isGenerating ? 'button' : 'submit'}
                                aria-label={isGenerating ? 'Stop generating' : 'Send message'}
                                onClick={isGenerating ? stopGeneration : undefined}
                                disabled={!isGenerating && !inputValue.trim()}
                                sx={{
                                    width: 42,
                                    height: 42,
                                    borderRadius: '11px',
                                    bgcolor: isGenerating ? '#d25555' : '#7668ff',
                                    color: '#fff',
                                    '&:hover': {bgcolor: isGenerating ? '#e26464' : '#867aff'},
                                    '&.Mui-disabled': {bgcolor: 'rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.22)'},
                                }}
                            >
                                {isGenerating ? <Stop sx={{fontSize: 18}}/> : <ArrowUpward sx={{fontSize: 20}}/>}
                            </IconButton>
                        </Paper>
                    </Box>
                )}
            </Box>
            </Box>
            </Box>
            <Dialog
                open={modelDialogOpen}
                onClose={isLoadingModel ? undefined : () => setModelDialogOpen(false)}
                fullWidth
                maxWidth="sm"
                aria-labelledby="change-model-title"
            >
                <Box sx={{p: 3}}>
                    <Typography id="change-model-title" sx={{fontSize: 18, fontWeight: 700, mb: 1}}>Change model</Typography>
                    <Typography sx={{fontSize: 12, color: 'text.secondary', mb: 2}}>
                        Choose a model, then load it. Your conversation stays open; a new model may need a download.
                    </Typography>
                    {isLoadingModel ? (
                        <>
                            <Typography role="status" sx={{fontSize: 12, mb: 1}}>{downloadStatus}</Typography>
                            <LinearProgress/>
                        </>
                    ) : (
                        <>
                            {modelPicker(draftModel, setDraftModel)}
                            {supportsF16 === false && (
                                <Typography sx={{fontSize: 12, color: '#ffb74d', mt: 1}}>
                                    This GPU lacks shader-f16. Choose a 32-bit model; 16-bit models are disabled.
                                </Typography>
                            )}
                            {criticalError && <Typography role="alert" color="error" sx={{fontSize: 12, mt: 1}}>{criticalError}</Typography>}
                            <Box sx={{display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 2}}>
                                <Button onClick={() => setModelDialogOpen(false)}>Cancel</Button>
                                <Button variant="contained" disabled={loadFinished && draftModel === selectedModel}
                                        onClick={() => void loadSelectedModel(draftModel)}>
                                    Load model
                                </Button>
                            </Box>
                        </>
                    )}
                </Box>
            </Dialog>
            <Dialog open={renamingChat !== null} onClose={() => setRenamingChat(null)} fullWidth maxWidth="xs">
                <Box component="form" onSubmit={submitRename} sx={{p: 3}}>
                    <Typography sx={{fontSize: 18, fontWeight: 700, mb: 2}}>Rename chat</Typography>
                    <TextField
                        autoFocus
                        fullWidth
                        label="Chat name"
                        value={chatName}
                        onChange={event => { setChatName(event.target.value); setRenameError(''); }}
                        error={!!renameError}
                        helperText={renameError}
                        inputProps={{maxLength: 100}}
                    />
                    <Box sx={{display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 2}}>
                        <Button type="button" onClick={() => setRenamingChat(null)}>Cancel</Button>
                        <Button type="submit" variant="contained">Save</Button>
                    </Box>
                </Box>
            </Dialog>
            <Drawer
                anchor="right"
                open={settingsOpen}
                onClose={() => setSettingsOpen(false)}
                PaperProps={{
                    sx: {
                        width: 'min(400px, 92vw)',
                        height: '100dvh',
                        borderRadius: '18px 0 0 18px',
                        bgcolor: '#15181f',
                        border: '1px solid rgba(255,255,255,0.09)',
                        backgroundImage: 'none',
                        boxShadow: '0 24px 80px rgba(0,0,0,0.55)',
                    },
                }}
            >
                <Box sx={{p: 2.5, height: '100%', overflowY: 'auto'}}>
                    <Box sx={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2}}>
                        <Typography sx={{fontSize: 17, fontWeight: 750}}>Settings</Typography>
                        <IconButton
                            aria-label="Close settings"
                            onClick={() => setSettingsOpen(false)}
                            sx={{width: 34, height: 34, color: 'text.secondary'}}
                        >
                            <Close sx={{fontSize: 18}}/>
                        </IconButton>
                    </Box>
                    <Divider sx={{borderColor: 'rgba(255,255,255,0.07)', mb: 2}}/>
                    <Box sx={{mb: 2.5}}>
                        <Box sx={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.25}}>
                            <Box>
                                <Typography sx={{fontSize: 13, fontWeight: 700}}>Personalize chat</Typography>
                                <Typography sx={{fontSize: 11, color: 'text.secondary', mt: 0.25}}>
                                    Your choices are saved on this device.
                                </Typography>
                            </Box>
                            <Button
                                size="small"
                                onClick={() => setAppearance(DEFAULT_APPEARANCE)}
                                sx={{textTransform: 'none', fontSize: 11, color: '#aaa2ff'}}
                            >
                                Reset
                            </Button>
                        </Box>
                        <Box sx={{display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 0.75, mb: 1.25}}>
                            {APPEARANCE_PRESETS.map(({name, colors}) => (
                                <Button
                                    key={name}
                                    onClick={() => setAppearance(current => ({...current, ...colors}))}
                                    sx={{
                                        minWidth: 0,
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: 0.5,
                                        py: 0.75,
                                        borderRadius: '9px',
                                        color: 'text.secondary',
                                        textTransform: 'none',
                                        fontSize: 10,
                                        border: appearance.background === colors.background
                                            ? '1px solid rgba(158,150,255,0.65)'
                                            : '1px solid rgba(255,255,255,0.06)',
                                        bgcolor: 'rgba(255,255,255,0.025)',
                                    }}
                                >
                                    <Box sx={{
                                        width: '100%',
                                        height: 15,
                                        borderRadius: '5px',
                                        background: `linear-gradient(90deg, ${colors.background} 0 34%, ${colors.assistantBubble} 34% 67%, ${colors.userBubble} 67%)`,
                                    }}/>
                                    {name}
                                </Button>
                            ))}
                        </Box>
                        <Box sx={{display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1}}>
                            {([
                                ['background', 'Background'],
                                ['userBubble', 'Your messages'],
                                ['assistantBubble', 'AI messages'],
                                ['messageText', 'Message text'],
                            ] as const).map(([key, label]) => (
                                <Box
                                    key={key}
                                    component="label"
                                    sx={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: 1,
                                        px: 1.25,
                                        py: 1,
                                        borderRadius: '10px',
                                        bgcolor: 'rgba(255,255,255,0.035)',
                                        border: '1px solid rgba(255,255,255,0.06)',
                                        cursor: 'pointer',
                                    }}
                                >
                                    <Typography sx={{fontSize: 11, color: 'text.secondary'}}>{label}</Typography>
                                    <Box
                                        component="input"
                                        type="color"
                                        aria-label={`${label} color`}
                                        value={appearance[key]}
                                        onChange={(event: ChangeEvent<HTMLInputElement>) => {
                                            setAppearance(current => ({
                                                ...current,
                                                [key]: event.target.value,
                                            }));
                                        }}
                                        sx={{
                                            width: 28,
                                            height: 24,
                                            p: 0,
                                            border: 0,
                                            borderRadius: '6px',
                                            bgcolor: 'transparent',
                                            cursor: 'pointer',
                                            '&::-webkit-color-swatch-wrapper': {p: 0},
                                            '&::-webkit-color-swatch': {border: '1px solid rgba(255,255,255,0.2)', borderRadius: '5px'},
                                            '&::-moz-color-swatch': {border: '1px solid rgba(255,255,255,0.2)', borderRadius: '5px'},
                                        }}
                                    />
                                </Box>
                            ))}
                        </Box>
                    </Box>
                    <Divider sx={{borderColor: 'rgba(255,255,255,0.07)', mb: 2}}/>
                    <Box sx={{mb: 2.5}}>
                        <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 1}}>
                            <Typography sx={{fontSize: 13, fontWeight: 700}}>Response length</Typography>
                            <Typography sx={{fontSize: 11, color: 'text.secondary'}}>
                                {effectiveResponseLength.toLocaleString()} tokens
                            </Typography>
                        </Box>
                        <Slider
                            aria-label="Response length"
                            value={effectiveResponseLength}
                            min={256}
                            max={responseLimit}
                            step={1}
                            onChange={(_, value) => {
                                if (typeof value === 'number') setResponseLength(value);
                            }}
                            valueLabelDisplay="auto"
                            valueLabelFormat={(value) => `${value} tokens`}
                            sx={{
                                color: '#8f83ff',
                                px: 0.5,
                                '& .MuiSlider-thumb': {width: 14, height: 14},
                            }}
                        />
                        <Box sx={{display: 'flex', justifyContent: 'space-between', mt: -0.75}}>
                            <Typography sx={{fontSize: 10, color: 'text.secondary'}}>Short</Typography>
                            <Typography sx={{fontSize: 10, color: 'text.secondary'}}>Long</Typography>
                        </Box>
                        {responseLimit < 2048 && (
                            <Typography sx={{fontSize: 11, color: 'text.secondary', mt: 1}}>
                                Limited to half this model's context window to leave room for your prompt.
                            </Typography>
                        )}
                    </Box>
                    <Divider sx={{borderColor: 'rgba(255,255,255,0.07)', mb: 2}}/>
                    <Box sx={{mb: 2.5}}>
                        <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 0.5}}>
                            <Typography sx={{fontSize: 13, fontWeight: 700}}>Creativity</Typography>
                            <Typography sx={{fontSize: 11, color: 'text.secondary'}}>
                                {responseTemperature.toFixed(1)}
                            </Typography>
                        </Box>
                        <Typography sx={{fontSize: 11, lineHeight: 1.5, color: 'text.secondary'}}>
                            Lower is more focused; higher gives more varied answers.
                        </Typography>
                        <Slider
                            aria-label="Creativity"
                            value={responseTemperature}
                            min={0}
                            max={1.5}
                            step={0.1}
                            onChange={(_, value) => {
                                if (typeof value === 'number') setResponseTemperature(value);
                            }}
                            valueLabelDisplay="auto"
                            valueLabelFormat={(value) => value.toFixed(1)}
                            sx={{
                                color: '#8f83ff',
                                px: 0.5,
                                '& .MuiSlider-thumb': {width: 14, height: 14},
                            }}
                        />
                    </Box>
                    <Divider sx={{borderColor: 'rgba(255,255,255,0.07)', mb: 2}}/>
                    <Box sx={{mb: 2.5}}>
                        <Box sx={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 0.5}}>
                            <Typography sx={{fontSize: 13, fontWeight: 700}}>Chat text size</Typography>
                            <Typography sx={{fontSize: 11, color: 'text.secondary'}}>
                                {chatFontSize}px
                            </Typography>
                        </Box>
                        <Slider
                            aria-label="Chat text size"
                            value={chatFontSize}
                            min={12}
                            max={20}
                            step={1}
                            onChange={(_, value) => {
                                if (typeof value === 'number') setChatFontSize(value);
                            }}
                            valueLabelDisplay="auto"
                            valueLabelFormat={(value) => `${value}px`}
                            sx={{
                                color: '#8f83ff',
                                px: 0.5,
                                '& .MuiSlider-thumb': {width: 14, height: 14},
                            }}
                        />
                    </Box>
                    <Divider sx={{borderColor: 'rgba(255,255,255,0.07)', mb: 2}}/>
                    <Box sx={{mb: 2.5}}>
                        <Typography sx={{fontSize: 13, fontWeight: 700, mb: 0.5}}>Conversation</Typography>
                        <Typography sx={{fontSize: 11, lineHeight: 1.5, color: 'text.secondary', mb: 1.25}}>
                            Copy or save your chat as a Markdown file. Image previews are not included.
                        </Typography>
                        <Button
                            fullWidth
                            variant="outlined"
                            startIcon={<ContentCopy/>}
                            disabled={messageHistory.length === 0 || isGenerating}
                            onClick={copyConversation}
                            sx={{mb: 1, borderRadius: '10px', justifyContent: 'flex-start', textTransform: 'none', color: 'text.secondary', borderColor: 'rgba(255,255,255,0.12)'}}
                        >
                            Copy conversation
                        </Button>
                        <Button
                            fullWidth
                            variant="outlined"
                            startIcon={<Download/>}
                            disabled={messageHistory.length === 0 || isGenerating}
                            onClick={downloadConversation}
                            sx={{mb: 1, borderRadius: '10px', justifyContent: 'flex-start', textTransform: 'none', color: 'text.secondary', borderColor: 'rgba(255,255,255,0.12)'}}
                        >
                            Download as Markdown
                        </Button>
                        {conversationFeedback && (
                            <Typography role="status" aria-live="polite" sx={{fontSize: 11, color: 'text.secondary', mt: 0.5}}>
                                {conversationFeedback}
                            </Typography>
                        )}
                    </Box>
                    <Button
                        fullWidth
                        variant="outlined"
                        startIcon={<DeleteOutline/>}
                        disabled={messageHistory.length === 0 || isGenerating}
                        onClick={clearConversation}
                        sx={{
                            mb: 2.5,
                            borderRadius: '10px',
                            justifyContent: 'flex-start',
                            textTransform: 'none',
                            color: '#f19999',
                            borderColor: 'rgba(241,153,153,0.25)',
                            '&:hover': {borderColor: '#f19999', bgcolor: 'rgba(241,153,153,0.06)'},
                        }}
                    >
                        Clear conversation
                    </Button>
                    <Divider sx={{borderColor: 'rgba(255,255,255,0.07)', mb: 2}}/>
                    <Box sx={{display: 'flex', alignItems: 'center', gap: 1.5, mb: 2}}>
                        <Box sx={{
                            width: 40,
                            height: 40,
                            borderRadius: '12px',
                            display: 'grid',
                            placeItems: 'center',
                            bgcolor: 'rgba(124,108,255,0.12)',
                            color: '#9e96ff',
                        }}>
                            <Memory/>
                        </Box>
                        <Box>
                            <Typography sx={{fontSize: 13, fontWeight: 700}}>{modelInfo ? modelLabel(modelInfo) : 'No model selected'}</Typography>
                            <Typography sx={{fontSize: 12, color: 'text.secondary', mt: 0.25}}>
                                {loadFinished ? 'Model ready' : 'Model not loaded'}
                            </Typography>
                        </Box>
                        <Chip
                            size="small"
                            label={loadFinished ? 'Ready' : 'Waiting'}
                            sx={{
                                ml: 'auto',
                                height: 26,
                                borderRadius: '8px',
                                bgcolor: loadFinished ? 'rgba(76,175,80,0.12)' : 'rgba(255,255,255,0.06)',
                                color: loadFinished ? '#81c995' : 'text.secondary',
                                '& .MuiChip-label': {fontSize: 11, fontWeight: 700},
                            }}
                        />
                    </Box>
                    <Box sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 1,
                        p: 1.5,
                        borderRadius: '12px',
                        bgcolor: 'rgba(255,255,255,0.035)',
                        border: '1px solid rgba(255,255,255,0.06)',
                    }}>
                        <Lock sx={{fontSize: 17, color: '#9e96ff'}}/>
                        <Typography sx={{fontSize: 12, color: 'text.secondary'}}>
                            Conversations stay in this browser and do not use a cloud AI API.
                        </Typography>
                    </Box>
                </Box>
            </Drawer>

            <Dialog
                open={disclaimerOpen}
                onClose={() => setDisclaimerOpen(false)}
                fullWidth
                maxWidth="xs"
                PaperProps={{
                    sx: {
                        m: 2,
                        borderRadius: '18px',
                        bgcolor: '#15181f',
                        border: '1px solid rgba(255,255,255,0.09)',
                        backgroundImage: 'none',
                        boxShadow: '0 24px 80px rgba(0,0,0,0.55)',
                    },
                }}
            >
                <Box sx={{p: 3}}>
                    <Typography sx={{fontSize: 18, fontWeight: 760, mb: 1}}>
                        A quick note about this AI
                    </Typography>
                    <Typography sx={{fontSize: 13, lineHeight: 1.7, color: 'rgba(255,255,255,0.5)', mb: 1.5}}>
                        BrowserLLM is an experimental, small AI model and may give incorrect, incomplete, or misleading answers. It is not a substitute for professional medical, legal, or financial advice. Verify important information with reliable sources before acting on it.
                        <br/><br/>
                        Use your own judgment; you are responsible for decisions and actions based on its responses. Avoid entering sensitive personal information.
                        <br/><br/>
                        I did not create the underlying AI model. Credit for the model goes to its creators.
                    </Typography>
                    <FormControlLabel
                        control={
                            <Checkbox
                                checked={dontShowDisclaimer}
                                onChange={(event) => {
                                    const checked = event.target.checked;
                                    setDontShowDisclaimer(checked);
                                    if (checked) {
                                        localStorage.setItem(DISCLAIMER_STORAGE_KEY, 'true');
                                    } else {
                                        localStorage.removeItem(DISCLAIMER_STORAGE_KEY);
                                    }
                                }}
                                size="small"
                                sx={{color: 'text.secondary', '&.Mui-checked': {color: '#9e96ff'}}}
                            />
                        }
                        label="Don't show this again"
                        sx={{
                            mb: 1.5,
                            color: 'text.secondary',
                            '& .MuiFormControlLabel-label': {fontSize: 12},
                        }}
                    />
                    <Button
                        fullWidth
                        onClick={() => setDisclaimerOpen(false)}
                        sx={{
                            height: 44,
                            borderRadius: '11px',
                            bgcolor: '#7668ff',
                            color: '#fff',
                            textTransform: 'none',
                            fontWeight: 700,
                            '&:hover': {bgcolor: '#867aff'},
                        }}
                    >
                        I understand
                    </Button>
                </Box>
            </Dialog>

            <Dialog
                open={offlineInfoOpen}
                onClose={() => setOfflineInfoOpen(false)}
                fullWidth
                maxWidth="xs"
                PaperProps={{
                    sx: {
                        m: 2,
                        borderRadius: '18px',
                        bgcolor: '#15181f',
                        border: '1px solid rgba(255,255,255,0.09)',
                        backgroundImage: 'none',
                        boxShadow: '0 24px 80px rgba(0,0,0,0.55)',
                    },
                }}
            >
                <Box sx={{p: 3, textAlign: 'center'}}>
                    <Box sx={{
                        width: 52,
                        height: 52,
                        mx: 'auto',
                        mb: 1.75,
                        borderRadius: '16px',
                        display: 'grid',
                        placeItems: 'center',
                        bgcolor: 'rgba(76,175,80,0.12)',
                        color: '#81c995',
                        border: '1px solid rgba(129,201,149,0.12)',
                    }}>
                        <WifiOff sx={{fontSize: 24}}/>
                    </Box>
                    <Typography sx={{fontSize: 18, fontWeight: 760, mb: 0.75}}>
                        AI without Wi-Fi
                    </Typography>
                    <Typography sx={{fontSize: 13, lineHeight: 1.6, color: 'text.secondary', mb: 2.5}}>
                        An internet connection is needed to download the model the first time. After it is saved in this browser, the AI runs on your device and can chat without Wi-Fi.
                    </Typography>
                    <Button
                        fullWidth
                        onClick={() => setOfflineInfoOpen(false)}
                        sx={{
                            height: 44,
                            borderRadius: '11px',
                            bgcolor: '#7668ff',
                            color: '#fff',
                            textTransform: 'none',
                            fontWeight: 700,
                            '&:hover': {bgcolor: '#867aff'},
                            '&.Mui-disabled': {
                                bgcolor: 'rgba(255,255,255,0.07)',
                                color: 'rgba(255,255,255,0.35)',
                            },
                        }}
                    >
                        Got it
                    </Button>
                </Box>
            </Dialog>
        </ThemeProvider>
    )
}

const darkTheme = createTheme({
    palette: {
        mode: 'dark',
        background: {
            default: '#0a0c10',
            paper: '#15181f',
        },
        primary: {
            main: '#7668ff',
        },
        secondary: {
            main: '#f48fb1',
        },
    },
});

