import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  MessageSquare,
  AlertCircle,
  X,
  FileDown,
  BookOpen,
  History,
  Sun,
  Moon,
  Trash2,
  Copy,
  Check,
  Database,
  Upload,
  Loader2,
  AlertTriangle,
  Maximize2,
  Minimize2,
  Minus,
  PanelRightOpen,
} from 'lucide-react';
import Header from './components/Header.jsx';
import AuthPage from './components/AuthPage.jsx';
import SummaryPanel from './components/SummaryPanel.jsx';
import SummarySkeleton from './components/SummarySkeleton.jsx';
import ChatPanel from './components/ChatPanel.jsx';
import TeachBackPanel from './components/TeachBackPanel.jsx';
import KnowledgeBasePanel from './components/KnowledgeBasePanel.jsx';
import HistoryDrawer from './components/HistoryDrawer.jsx';
import ToastContainer from './components/ToastContainer.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import {
  askDocumentQuestion,
  clearHistory as clearHistoryApi,
  clearSummaryChat,
  deleteHistoryItem,
  deleteRagDocument,
  deleteWeakTopic,
  evaluateTeachBack,
  extractDocumentFile,
  fetchCurrentUser,
  fetchHistory,
  fetchHistoryItem,
  fetchRagDocuments,
  fetchWeakTopics,
  ingestRagDocument,
  logoutUser,
  markWeakTopicMastered,
  queryRagKnowledgeBase,
  summarizeDocument,
} from './api.js';
import { SAMPLE_DOCUMENT } from './data/sampleDoc.js';
import { exportAsMarkdown, exportAsPdf, exportAsText } from './utils/exportUtils.js';
import { renderDocumentText } from './utils/textFormat.jsx';

const HISTORY_KEY = 'briefai_history_v1';
const AUTH_TOKEN_KEY = 'briefai_auth_token';
const AUTH_USER_KEY = 'briefai_auth_user';
const THEME_KEY = 'briefai_theme';
const SIDEBAR_KEY = 'briefai_sidebar_open';
const RIGHT_PANEL_WIDTH_KEY = 'briefai_right_panel_width';
const RIGHT_PANEL_MODE_KEY = 'briefai_right_panel_mode';
const ALLOWED_THEMES = ['light', 'dark', 'sepia', 'forest', 'ocean'];

function loadStoredUser() {
  try {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    const rawUser = localStorage.getItem(AUTH_USER_KEY);
    if (!token || !rawUser) return null;
    return JSON.parse(rawUser);
  } catch {
    return null;
  }
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function loadInitialTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (ALLOWED_THEMES.includes(saved)) return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function loadInitialSidebarOpen() {
  try {
    const saved = localStorage.getItem(SIDEBAR_KEY);
    if (saved === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function clampPanelWidth(width) {
  const minW = 320;
  const maxW =
    typeof window !== 'undefined'
      ? Math.max(minW, Math.floor(window.innerWidth * 0.7))
      : 900;
  return Math.min(maxW, Math.max(minW, width));
}

function loadInitialPanelWidth() {
  try {
    const raw = Number(localStorage.getItem(RIGHT_PANEL_WIDTH_KEY));
    if (Number.isFinite(raw) && raw >= 320) {
      return clampPanelWidth(raw);
    }
  } catch {
    // Ignore
  }
  return clampPanelWidth(500);
}

function loadInitialPanelMode() {
  try {
    const saved = localStorage.getItem(RIGHT_PANEL_MODE_KEY);
    if (saved === 'normal' || saved === 'maximized' || saved === 'minimized') {
      return saved;
    }
  } catch {
    // Ignore
  }
  return 'normal';
}

export default function App() {
  const [user, setUser] = useState(loadStoredUser);
  const [theme, setTheme] = useState(loadInitialTheme);
  const [sidebarOpen, setSidebarOpen] = useState(loadInitialSidebarOpen);
  const [rightPanelWidth, setRightPanelWidth] = useState(loadInitialPanelWidth);
  const [rightPanelMode, setRightPanelMode] = useState(loadInitialPanelMode);
  const [isResizingPanel, setIsResizingPanel] = useState(false);
  const [activeCitationSpan, setActiveCitationSpan] = useState(null);
  const [inputMode, setInputMode] = useState('upload');
  const [documentData, setDocumentData] = useState(null);
  const [pastedText, setPastedText] = useState('');

  const [style, setStyle] = useState('executive');
  const [length, setLength] = useState('medium');
  const [focus, setFocus] = useState('');

  const [isExtracting, setIsExtracting] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [isAsking, setIsAsking] = useState(false);

  const [activeTab, setActiveTab] = useState('summary'); // 'summary' | 'chat' | 'teach' | 'kb'
  const [mobilePane, setMobilePane] = useState('document'); // 'list' | 'document' | 'panel'
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);
  const docPageRef = useRef(null);
  const [summaryResult, setSummaryResult] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [ragScope, setRagScope] = useState('document'); // 'document' | 'kb'
  const [ragDocuments, setRagDocuments] = useState([]);
  const [weakTopics, setWeakTopics] = useState([]);
  const [isIndexingRag, setIsIndexingRag] = useState(false);
  const [error, setError] = useState('');
  const [sourceCopied, setSourceCopied] = useState(false);

  const [history, setHistory] = useState(loadHistory);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((message, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, message, type }].slice(-4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, String(sidebarOpen));
    } catch {
      // Ignore storage errors
    }
  }, [sidebarOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(RIGHT_PANEL_WIDTH_KEY, String(rightPanelWidth));
    } catch {
      // Ignore storage errors
    }
  }, [rightPanelWidth]);

  useEffect(() => {
    try {
      localStorage.setItem(RIGHT_PANEL_MODE_KEY, rightPanelMode);
    } catch {
      // Ignore storage errors
    }
  }, [rightPanelMode]);

  useEffect(() => {
    const onResize = () => {
      setRightPanelWidth((prev) => clampPanelWidth(prev));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleStartPanelResize = useCallback((e) => {
    e.preventDefault();
    setIsResizingPanel(true);

    const onPointerMove = (moveEvent) => {
      const nextWidth = clampPanelWidth(window.innerWidth - moveEvent.clientX);
      setRightPanelWidth(nextWidth);
    };

    const onPointerUp = () => {
      setIsResizingPanel(false);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => !prev);
  }, []);

  const loadRemoteHistory = useCallback(async () => {
    try {
      const data = await fetchHistory();
      if (Array.isArray(data?.items)) {
        setHistory(data.items);
      }
    } catch {
      // Keep local history fallback if offline
    }
  }, []);

  const loadRagDocuments = useCallback(async () => {
    try {
      const data = await fetchRagDocuments();
      if (Array.isArray(data?.documents)) {
        setRagDocuments(data.documents);
      }
    } catch {
      // Ignore if not authenticated yet
    }
  }, []);

  const loadWeakTopics = useCallback(async () => {
    try {
      const data = await fetchWeakTopics();
      if (Array.isArray(data?.topics)) {
        setWeakTopics(data.topics);
      }
    } catch {
      // Ignore if not authenticated yet
    }
  }, []);

  useEffect(() => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (token) {
      fetchCurrentUser(token)
        .then((res) => {
          if (res?.user) {
            setUser(res.user);
            localStorage.setItem(AUTH_USER_KEY, JSON.stringify(res.user));
            loadRemoteHistory();
            loadRagDocuments();
            loadWeakTopics();
          }
        })
        .catch(() => {
          localStorage.removeItem(AUTH_TOKEN_KEY);
          localStorage.removeItem(AUTH_USER_KEY);
          setUser(null);
        });
    }
  }, [loadRemoteHistory, loadRagDocuments, loadWeakTopics]);

  useEffect(() => {
    if (!activeCitationSpan) return;
    const timer = setTimeout(() => {
      const mark = docPageRef.current?.querySelector('.ui-highlight');
      mark?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
    return () => clearTimeout(timer);
  }, [activeCitationSpan]);

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 20)));
    } catch {
      // Ignore storage quota issues
    }
  }, [history]);

  const getActivePayload = useCallback(() => {
    if (inputMode === 'paste') {
      return {
        text: pastedText.trim(),
        pdfBase64: null,
        imageBase64: null,
        imageMimeType: null,
        fileName: 'Pasted Text',
      };
    }
    return {
      text: documentData?.text || '',
      pdfBase64: documentData?.pdfBase64 || null,
      imageBase64: documentData?.imageBase64 || null,
      imageMimeType: documentData?.imageMimeType || null,
      fileName: documentData?.fileName || 'Document',
    };
  }, [inputMode, pastedText, documentData]);

  const hasActiveDocument =
    (inputMode === 'paste' && pastedText.trim().length > 0) ||
    (inputMode === 'upload' && Boolean(documentData));

  const handleFileSelected = async (file) => {
    setError('');
    setIsExtracting(true);
    try {
      const extracted = await extractDocumentFile(file);
      setDocumentData(extracted);
      setSummaryResult(null);
      setChatMessages([]);
      setActiveTab('summary');
      addToast(`Loaded "${extracted.fileName}"`, 'success');
    } catch (err) {
      const msg = err.message || 'Failed to read the file.';
      setError(msg);
      addToast(msg, 'error');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleClearDocument = useCallback(() => {
    setDocumentData(null);
    setPastedText('');
    setSummaryResult(null);
    setChatMessages([]);
    setError('');
    setActiveTab('summary');
    addToast('Cleared current document.', 'info');
  }, [addToast]);

  const handleLoadSample = useCallback(() => {
    const words = SAMPLE_DOCUMENT.text.trim().split(/\s+/).length;
    setInputMode('upload');
    setDocumentData({
      fileName: SAMPLE_DOCUMENT.fileName,
      fileType: SAMPLE_DOCUMENT.fileType,
      fileSize: SAMPLE_DOCUMENT.text.length,
      pageCount: 2,
      text: SAMPLE_DOCUMENT.text,
      wordCount: words,
      charCount: SAMPLE_DOCUMENT.text.length,
      readingMinutes: Math.max(1, Math.round(words / 220)),
      truncated: false,
      isScannedPdf: false,
      pdfBase64: null,
    });
    setSummaryResult(null);
    setChatMessages([]);
    setError('');
    setActiveTab('summary');
    addToast('Sample report loaded. Ready to summarize!', 'info');
  }, [addToast]);

  const handleSummarize = useCallback(async () => {
    setError('');
    const payload = getActivePayload();

    if (!payload.text && !payload.pdfBase64 && !payload.imageBase64) {
      setError('Please upload a document or paste some text first.');
      return;
    }

    setIsSummarizing(true);
    setActiveTab('summary');
    try {
      const result = await summarizeDocument({
        ...payload,
        style,
        length,
        focus,
        provider: 'auto',
      });
      setSummaryResult(result);

      const entry = {
        id: result?.meta?.summaryId || `${Date.now()}`,
        createdAt: result?.meta?.generatedAt || new Date().toISOString(),
        result,
        sourceText: payload.text.slice(0, 60000),
        fileName: payload.fileName,
      };
      setHistory((prev) => [entry, ...prev.filter((h) => h.id !== entry.id)].slice(0, 50));
      addToast('Summary generated successfully.', 'success');
    } catch (err) {
      const msg = err.message || 'Could not generate summary.';
      setError(msg);
      addToast(msg, 'error');
    } finally {
      setIsSummarizing(false);
    }
  }, [getActivePayload, style, length, focus, addToast]);

  const handleAsk = async (question) => {
    setError('');
    const payload = getActivePayload();

    if (ragScope === 'kb') {
      if (ragDocuments.length === 0) {
        setError('Index at least one document in the Knowledge Base first.');
        return;
      }
    } else if (!payload.text && !payload.pdfBase64 && !payload.imageBase64) {
      setError('Please upload a document or paste text before asking questions.');
      return;
    }

    setActiveTab('chat');
    const nextHistory = [...chatMessages, { role: 'user', content: question }];
    setChatMessages(nextHistory);
    setIsAsking(true);

    try {
      const res =
        ragScope === 'kb'
          ? await queryRagKnowledgeBase({
              question,
              history: chatMessages,
              summaryId: summaryResult?.meta?.summaryId || null,
            })
          : await askDocumentQuestion({
              ...payload,
              history: chatMessages,
              question,
              summaryId: summaryResult?.meta?.summaryId || null,
              provider: 'auto',
            });

      setChatMessages([
        ...nextHistory,
        { role: 'assistant', content: res.answer, citations: res.citations || [] },
      ]);
    } catch (err) {
      setError(err.message || 'Failed to answer your question.');
      setChatMessages([
        ...nextHistory,
        {
          role: 'assistant',
          content: `**Error:** ${err.message || 'Could not reach the server.'}`,
        },
      ]);
    } finally {
      setIsAsking(false);
    }
  };

  const handleIndexActiveDocument = async () => {
    const payload = getActivePayload();
    if (!payload.text || payload.text.trim().length < 20) {
      addToast('Load or paste a text document first to index into Knowledge Base.', 'error');
      return;
    }
    setIsIndexingRag(true);
    try {
      const res = await ingestRagDocument({
        text: payload.text,
        fileName: payload.fileName,
        fileType: inputMode === 'paste' ? 'PASTE' : documentData?.fileType || 'TEXT',
      });
      if (res?.document) {
        setRagDocuments((prev) => [res.document, ...prev]);
        addToast(
          `Indexed "${res.document.fileName}" (${res.document.chunkCount} chunks)`,
          'success'
        );
      }
    } catch (err) {
      addToast(err.message || 'Failed to index document.', 'error');
    } finally {
      setIsIndexingRag(false);
    }
  };

  const handleDeleteRagDoc = async (id) => {
    setRagDocuments((prev) => prev.filter((d) => d.id !== id));
    try {
      await deleteRagDocument(id);
      addToast('Removed document from Knowledge Base.', 'info');
    } catch (err) {
      addToast(err.message || 'Failed to remove document.', 'error');
    }
  };

  const handleEvaluateTeachBack = async ({ topic, explanation }) => {
    const payload = getActivePayload();
    const res = await evaluateTeachBack({
      ...payload,
      topic,
      explanation,
    });
    if (Array.isArray(res?.weakTopics)) {
      setWeakTopics(res.weakTopics);
    }
    return res;
  };

  const handleMarkWeakTopicMastered = async (id) => {
    setWeakTopics((prev) => prev.filter((t) => t.id !== id));
    try {
      await markWeakTopicMastered(id);
      addToast('Marked topic as revised.', 'success');
    } catch {
      // Ignore
    }
  };

  const handleDeleteWeakTopic = async (id) => {
    setWeakTopics((prev) => prev.filter((t) => t.id !== id));
    try {
      await deleteWeakTopic(id);
    } catch {
      // Ignore
    }
  };

  const handleSelectHistory = async (item) => {
    setSummaryResult(item.result);
    if (item.sourceText) {
      const words = item.sourceText.trim().split(/\s+/).length;
      setInputMode('upload');
      setDocumentData({
        fileName: item.fileName || item.result?.meta?.fileName || 'Saved Document',
        fileType: 'SAVED',
        fileSize: item.sourceText.length,
        pageCount: null,
        text: item.sourceText,
        wordCount: words,
        charCount: item.sourceText.length,
        readingMinutes: Math.max(1, Math.round(words / 220)),
        truncated: false,
        isScannedPdf: false,
        pdfBase64: null,
      });
    }
    setChatMessages([]);
    setActiveTab('summary');
    setHistoryOpen(false);

    try {
      const detail = await fetchHistoryItem(item.id);
      if (Array.isArray(detail?.item?.chatMessages)) {
        setChatMessages(
          detail.item.chatMessages.map((m) => ({
            role: m.role,
            content: m.content,
            citations: m.citations || [],
          }))
        );
      }
    } catch {
      // Ignore if item is only local
    }
    addToast('Loaded summary from history.', 'info');
  };

  const handleDeleteHistory = async (id) => {
    setHistory((prev) => prev.filter((item) => item.id !== id));
    try {
      await deleteHistoryItem(id);
    } catch {
      // Ignore if local-only
    }
    addToast('Removed item from history.', 'info');
  };

  const handleAuthSuccess = ({ token, user: authedUser }) => {
    localStorage.setItem(AUTH_TOKEN_KEY, token);
    localStorage.setItem(AUTH_USER_KEY, JSON.stringify(authedUser));
    setUser(authedUser);
    setError('');
    loadRemoteHistory();
    loadRagDocuments();
    loadWeakTopics();
    addToast(`Welcome, ${authedUser?.name || 'back'}!`, 'success');
  };

  const handleLogout = () => {
    logoutUser().catch(() => {});
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
    setUser(null);
    setSummaryResult(null);
    setChatMessages([]);
    setRagDocuments([]);
    setDocumentData(null);
    setPastedText('');
    setError('');
  };

  // Global keyboard shortcuts (Ctrl+K Command Palette, Ctrl+Enter Summarize)
  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((o) => !o);
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (!isSummarizing && !isExtracting && hasActiveDocument) {
          e.preventDefault();
          handleSummarize();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, isSummarizing, isExtracting, hasActiveDocument, handleSummarize]);

  const commandActions = useMemo(
    () => [
      {
        id: 'summarize',
        label: 'Summarize document',
        group: 'Workflow',
        keywords: 'generate run ai summary',
        shortcut: 'Ctrl+Enter',
        icon: FileText,
        disabled: !hasActiveDocument || isSummarizing || isExtracting,
        onSelect: handleSummarize,
      },
      {
        id: 'sample',
        label: 'Load sample document',
        group: 'Workflow',
        keywords: 'demo try example',
        icon: BookOpen,
        onSelect: handleLoadSample,
      },
      {
        id: 'tab-summary',
        label: 'Switch to Summary tab',
        group: 'Navigation',
        icon: FileText,
        onSelect: () => setActiveTab('summary'),
      },
      {
        id: 'tab-chat',
        label: 'Switch to Ask document',
        group: 'Navigation',
        icon: MessageSquare,
        onSelect: () => setActiveTab('chat'),
      },
      {
        id: 'tab-kb',
        label: 'Open Knowledge base',
        group: 'Navigation',
        icon: Database,
        onSelect: () => setActiveTab('kb'),
      },
      {
        id: 'tab-source',
        label: 'Focus document page',
        group: 'Navigation',
        icon: BookOpen,
        disabled: !hasActiveDocument,
        onSelect: () => setMobilePane('document'),
      },
      {
        id: 'history',
        label: 'Open Summary history',
        group: 'Workspace',
        icon: History,
        onSelect: () => setHistoryOpen(true),
      },
      {
        id: 'theme',
        label: theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode',
        group: 'Appearance',
        icon: theme === 'dark' ? Sun : Moon,
        onSelect: toggleTheme,
      },
      {
        id: 'export-pdf',
        label: 'Export summary as PDF',
        group: 'Export',
        icon: FileDown,
        disabled: !summaryResult,
        onSelect: () => {
          if (summaryResult) {
            exportAsPdf(summaryResult);
            addToast('Downloaded PDF report.', 'success');
          }
        },
      },
      {
        id: 'export-md',
        label: 'Export summary as Markdown',
        group: 'Export',
        icon: FileText,
        disabled: !summaryResult,
        onSelect: () => {
          if (summaryResult) {
            exportAsMarkdown(summaryResult);
            addToast('Downloaded Markdown report.', 'success');
          }
        },
      },
      {
        id: 'export-txt',
        label: 'Export summary as plain text',
        group: 'Export',
        icon: FileText,
        disabled: !summaryResult,
        onSelect: () => {
          if (summaryResult) {
            exportAsText(summaryResult);
            addToast('Downloaded plain text report.', 'success');
          }
        },
      },
      {
        id: 'clear',
        label: 'Clear current document',
        group: 'Workflow',
        icon: Trash2,
        disabled: !hasActiveDocument,
        onSelect: handleClearDocument,
      },
    ],
    [
      hasActiveDocument,
      isSummarizing,
      isExtracting,
      handleSummarize,
      handleLoadSample,
      theme,
      toggleTheme,
      summaryResult,
      addToast,
      handleClearDocument,
    ]
  );

  if (!user) {
    return (
      <>
        <AuthPage
          onAuthSuccess={handleAuthSuccess}
          theme={theme}
          onSelectTheme={setTheme}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const activeSourceText = inputMode === 'paste' ? pastedText : documentData?.text || '';
  const activeDocTitle =
    inputMode === 'paste'
      ? 'Pasted text'
      : documentData?.fileName || null;
  const activeWordCount =
    inputMode === 'paste'
      ? pastedText.trim()
        ? pastedText.trim().split(/\s+/).length
        : 0
      : documentData?.wordCount || 0;
  const canSummarize =
    !isExtracting &&
    !isSummarizing &&
    ((inputMode === 'paste' && pastedText.trim().length >= 20) ||
      (inputMode === 'upload' && Boolean(documentData)));

  const handleDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileSelected(file);
  };

  const handleFileInputChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      handleFileSelected(file);
      setMobilePane('document');
    }
    e.target.value = '';
  };

  const handleCopySource = async () => {
    if (!activeSourceText) return;
    try {
      await navigator.clipboard.writeText(activeSourceText);
      setSourceCopied(true);
      addToast('Source text copied to clipboard.', 'success');
      setTimeout(() => setSourceCopied(false), 1600);
    } catch {
      addToast('Could not copy source text.', 'error');
    }
  };

  const STYLES = [
    { id: 'executive', label: 'Executive' },
    { id: 'bullet', label: 'Bullets' },
    { id: 'detailed', label: 'Detailed' },
    { id: 'teacher', label: 'Friendly teacher (Hinglish)' },
  ];
  const LENGTHS = [
    { id: 'short', label: 'Short' },
    { id: 'medium', label: 'Medium' },
    { id: 'long', label: 'Long' },
  ];
  const quickActions =
    documentData?.quickActions || summaryResult?.meta?.quickActions || [];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-canvas">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.txt,.md,.markdown,.png,.jpg,.jpeg,.webp"
        onChange={handleFileInputChange}
        className="hidden"
      />

      <Header
        user={user}
        onLogout={handleLogout}
        historyCount={history.length}
        onOpenHistory={() => setHistoryOpen(true)}
        onOpenCommandPalette={() => setCommandOpen(true)}
        onToggleSidebar={() => {
          toggleSidebar();
          if (!sidebarOpen) setMobilePane('list');
        }}
        sidebarOpen={sidebarOpen}
        theme={theme}
        onSelectTheme={setTheme}
      />

      {/* Mobile single-column switcher (< lg) */}
      <div className="flex shrink-0 border-b border-line bg-page lg:hidden">
        <button
          type="button"
          onClick={() => setMobilePane('list')}
          className={`flex-1 border-b-2 py-2.5 text-sm font-medium transition-colors ${
            mobilePane === 'list'
              ? 'border-[var(--button)] text-primary'
              : 'border-transparent text-muted'
          }`}
        >
          Files
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('document')}
          className={`flex-1 border-b-2 py-2.5 text-sm font-medium transition-colors ${
            mobilePane === 'document'
              ? 'border-[var(--button)] text-primary'
              : 'border-transparent text-muted'
          }`}
        >
          Document
        </button>
        <button
          type="button"
          onClick={() => setMobilePane('panel')}
          className={`flex-1 border-b-2 py-2.5 text-sm font-medium transition-colors ${
            mobilePane === 'panel'
              ? 'border-[var(--button)] text-primary'
              : 'border-transparent text-muted'
          }`}
        >
          {activeTab === 'summary'
            ? 'Summary'
            : activeTab === 'chat'
            ? 'Ask'
            : activeTab === 'teach'
            ? 'Explain'
            : 'My files'}
        </button>
      </div>

      {/* Three-column workspace */}
      <div className={`flex min-h-0 flex-1 overflow-hidden ${isResizingPanel ? 'select-none' : ''}`}>
        {/* Left sidebar (240px, collapsible & persisted) */}
        <aside
          className={`${
            mobilePane === 'list' ? 'flex' : 'hidden'
          } ${
            sidebarOpen && rightPanelMode !== 'maximized' ? 'lg:flex' : 'lg:hidden'
          } w-full shrink-0 flex-col border-r border-line bg-sidebar lg:w-[240px]`}
        >
          <div className="space-y-2.5 border-b border-line p-4">
            <button
              type="button"
              onClick={() => {
                setInputMode('upload');
                fileInputRef.current?.click();
              }}
              className="ui-btn-primary w-full"
            >
              <Upload className="h-4 w-4" />
              Upload document
            </button>

            <button
              type="button"
              onClick={() => {
                setInputMode('paste');
                setActiveCitationSpan(null);
                setMobilePane('document');
              }}
              className="ui-btn-secondary w-full"
            >
              Paste text
            </button>

            <button
              type="button"
              onClick={() => {
                handleLoadSample();
                setActiveCitationSpan(null);
                setMobilePane('document');
              }}
              className="w-full py-1.5 text-center text-xs font-medium text-accent hover:underline"
            >
              Try sample
            </button>

            <p className="pt-0.5 text-xs leading-relaxed text-muted">
              PDF, DOCX, TXT, MD, PNG, JPG, WEBP
            </p>
          </div>

          <div className="thin-scroll flex-1 overflow-y-auto p-2">
            <p className="px-2 pb-1.5 pt-1 text-xs font-medium text-muted">
              Documents
            </p>

            {!hasActiveDocument && history.length === 0 ? (
              <p className="px-2 py-4 text-xs text-muted">
                No documents yet. Upload a file or try the sample above.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {hasActiveDocument && (
                  <li>
                    <div className="flex items-center justify-between gap-1 rounded-[6px] bg-canvas px-2.5 py-2">
                      <button
                        type="button"
                        onClick={() => setMobilePane('document')}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-sm font-medium text-primary">
                          {activeDocTitle || 'Untitled document'}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">
                          {activeWordCount > 0
                            ? `${activeWordCount.toLocaleString()} words`
                            : documentData?.fileType || 'Active'}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCitationSpan(null);
                          handleClearDocument();
                        }}
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[4px] text-muted hover:text-primary"
                        title="Remove document"
                        aria-label="Remove document"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                )}

                {history.map((item) => {
                  const isActive =
                    summaryResult?.meta?.summaryId &&
                    summaryResult.meta.summaryId === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCitationSpan(null);
                          handleSelectHistory(item);
                          setMobilePane('document');
                        }}
                        className={`w-full rounded-[6px] px-2.5 py-2 text-left transition-colors ${
                          isActive
                            ? 'bg-canvas text-primary'
                            : 'text-primary hover:bg-page'
                        }`}
                      >
                        <p className="truncate text-sm font-medium">
                          {item.result?.title || item.fileName || 'Document'}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-muted">
                          {item.fileName || 'Saved summary'}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>

        {/* Centre column: readable white page (max 640px) filling free space */}
        <main
          className={`${
            mobilePane === 'document' ? 'flex' : 'hidden'
          } ${
            rightPanelMode === 'maximized' ? 'lg:hidden' : 'lg:flex'
          } thin-scroll min-w-0 flex-1 flex-col overflow-y-auto bg-canvas px-4 py-6 sm:px-8 sm:py-8`}
        >
          {error && (
            <div className="ui-error mx-auto mb-5 flex w-full max-w-[640px] items-start justify-between gap-3 px-4 py-3 text-sm">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error} Check your file or try again.</span>
              </div>
              <button
                type="button"
                onClick={() => setError('')}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] hover:opacity-75"
                aria-label="Dismiss error"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <div
            ref={docPageRef}
            className="mx-auto w-full max-w-[640px] flex-1 border border-line bg-page px-6 py-8 sm:px-10 sm:py-10"
          >
            {inputMode === 'paste' ? (
              <div className="flex h-full min-h-[420px] flex-col">
                <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
                  <h1 className="font-doc text-xl font-semibold text-primary">
                    Pasted text
                  </h1>
                  <div className="flex items-center gap-3 text-xs text-muted">
                    <span>{activeWordCount.toLocaleString()} words</span>
                    {pastedText && (
                      <button
                        type="button"
                        onClick={() => setPastedText('')}
                        className="font-medium text-accent hover:underline"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Paste an article, lecture notes, report excerpt, or meeting transcript…"
                  className="thin-scroll min-h-[360px] w-full flex-1 resize-y border-0 bg-transparent font-doc text-[17px] leading-[1.75] text-primary placeholder-[var(--muted)] outline-none"
                />
              </div>
            ) : !documentData ? (
              <button
                type="button"
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`flex min-h-[420px] w-full cursor-pointer flex-col items-center justify-center rounded-[6px] border border-dashed px-6 py-16 text-center transition-colors ${
                  isDragging
                    ? 'border-[var(--button)] bg-sidebar'
                    : 'border-line bg-page hover:border-[var(--text)]'
                }`}
              >
                {isExtracting ? (
                  <>
                    <Loader2 className="mb-3 h-6 w-6 animate-spin text-primary" />
                    <p className="font-doc text-lg font-semibold text-primary">
                      Reading your document…
                    </p>
                    <p className="mt-1.5 text-sm text-muted">
                      Extracting text so you can read and summarize it.
                    </p>
                  </>
                ) : (
                  <>
                    <Upload className="mb-4 h-6 w-6 text-muted" />
                    <p className="font-doc text-xl font-semibold text-primary">
                      Drop a document here
                    </p>
                    <p className="mt-2 text-sm text-muted">
                      Or <span className="font-medium text-accent underline underline-offset-2">choose a file</span> to get started.
                    </p>
                    <p className="mt-3 text-xs text-muted">
                      Supports PDF, Word, text, Markdown, or photos
                    </p>
                  </>
                )}
              </button>
            ) : (
              <div>
                <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                  <div className="min-w-0">
                    <h1 className="font-doc text-2xl font-semibold leading-snug text-primary">
                      {documentData.fileName}
                    </h1>
                    <p className="mt-1 text-xs text-muted">
                      {[
                        documentData.fileType,
                        documentData.pageCount
                          ? `${documentData.pageCount} ${documentData.pageCount === 1 ? 'page' : 'pages'}`
                          : null,
                        documentData.wordCount > 0
                          ? `${documentData.wordCount.toLocaleString()} words`
                          : null,
                        documentData.readingMinutes > 0
                          ? `~${documentData.readingMinutes} min read`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  {activeSourceText && (
                    <button
                      type="button"
                      onClick={handleCopySource}
                      className="ui-btn-secondary shrink-0"
                    >
                      {sourceCopied ? (
                        <>
                          <Check className="h-4 w-4" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4 text-muted" />
                          Copy
                        </>
                      )}
                    </button>
                  )}
                </div>

                {documentData.isScannedPdf && (
                  <div className="mb-5 flex items-start gap-2 border-l-2 border-[var(--button)] pl-3 text-sm text-muted">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>
                      Scanned or image-based PDF detected. Pages will be analyzed directly with vision.
                    </span>
                  </div>
                )}

                {documentData.truncated && (
                  <div className="mb-5 flex items-start gap-2 border-l-2 border-[var(--button)] pl-3 text-sm text-muted">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>
                      Document trimmed to the first 300,000 characters for processing.
                    </span>
                  </div>
                )}

                {documentData.isImage && documentData.imageBase64 ? (
                  <div className="flex justify-center pt-2">
                    <img
                      src={`data:${documentData.imageMimeType || 'image/jpeg'};base64,${documentData.imageBase64}`}
                      alt={documentData.fileName}
                      className="max-w-full rounded-[6px] border border-line object-contain"
                    />
                  </div>
                ) : (
                  <div className="whitespace-pre-wrap font-doc text-[17px] leading-[1.75] text-primary">
                    {activeSourceText
                      ? renderDocumentText(activeSourceText, activeCitationSpan)
                      : 'No plain text found. You can still summarize this scanned document.'}
                  </div>
                )}
              </div>
            )}
          </div>
        </main>

        {/* Drag-resize handle on desktop when panel is normal */}
        {rightPanelMode === 'normal' && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize right panel"
            data-dragging={isResizingPanel}
            onPointerDown={handleStartPanelResize}
            className="panel-resize-handle hidden shrink-0 lg:block"
          />
        )}

        {/* Right panel: resizable (320px to 70%), maximizable, minimizable (kept mounted to preserve state) */}
        <aside
          style={{ '--right-panel-width': `${rightPanelWidth}px` }}
          className={`${
            mobilePane === 'panel' ? 'flex' : 'hidden'
          } ${
            rightPanelMode === 'minimized'
              ? 'lg:hidden'
              : rightPanelMode === 'maximized'
              ? 'lg:flex lg:w-full lg:flex-1'
              : 'lg:flex lg:w-[var(--right-panel-width)]'
          } min-h-0 w-full shrink-0 flex-col bg-page ${
            rightPanelMode === 'maximized' ? '' : 'border-l border-line lg:border-l-0'
          }`}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-line px-4 sm:px-5">
            <nav
              aria-label="Workspace panels"
              className="thin-scroll flex min-w-0 flex-1 overflow-x-auto"
            >
              <button
                type="button"
                onClick={() => setActiveTab('summary')}
                className={`shrink-0 border-b-2 py-3 pr-3.5 text-sm font-medium transition-colors ${
                  activeTab === 'summary'
                    ? 'border-[var(--button)] text-primary'
                    : 'border-transparent text-muted hover:text-primary'
                }`}
              >
                Summary
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className={`shrink-0 border-b-2 px-3.5 py-3 text-sm font-medium transition-colors ${
                  activeTab === 'chat'
                    ? 'border-[var(--button)] text-primary'
                    : 'border-transparent text-muted hover:text-primary'
                }`}
              >
                Ask
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('teach')}
                className={`shrink-0 border-b-2 px-3.5 py-3 text-sm font-medium transition-colors ${
                  activeTab === 'teach'
                    ? 'border-[var(--button)] text-primary'
                    : 'border-transparent text-muted hover:text-primary'
                }`}
              >
                Explain
                {weakTopics.length > 0 && (
                  <span className="ml-1 text-xs text-muted">({weakTopics.length})</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('kb')}
                className={`shrink-0 border-b-2 pl-3.5 py-3 text-sm font-medium transition-colors ${
                  activeTab === 'kb'
                    ? 'border-[var(--button)] text-primary'
                    : 'border-transparent text-muted hover:text-primary'
                }`}
              >
                My files
              </button>
            </nav>

            {/* Desktop window controls: Maximize / Restore / Minimize */}
            <div className="ml-2 hidden shrink-0 items-center gap-1 lg:flex">
              {rightPanelMode === 'maximized' ? (
                <button
                  type="button"
                  onClick={() => setRightPanelMode('normal')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-muted hover:bg-sidebar hover:text-primary"
                  title="Restore panel size"
                  aria-label="Restore panel size"
                >
                  <Minimize2 className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setRightPanelMode('maximized')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-muted hover:bg-sidebar hover:text-primary"
                  title="Maximize panel"
                  aria-label="Maximize panel"
                >
                  <Maximize2 className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setRightPanelMode('minimized')}
                className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-muted hover:bg-sidebar hover:text-primary"
                title="Minimize panel"
                aria-label="Minimize panel"
              >
                <Minus className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            className={`min-h-0 flex-1 p-4 sm:p-5 ${
              activeTab === 'summary' || activeTab === 'teach'
                ? 'thin-scroll overflow-y-auto'
                : 'flex flex-col overflow-hidden'
            }`}
          >
            {activeTab === 'summary' ? (
              <div className="space-y-5">
                {/* Compact Style & Length dropdowns + Summarize button */}
                <div className="space-y-3 border-b border-line pb-5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="summary-style" className="mb-1 block text-xs font-medium text-muted">
                        Style
                      </label>
                      <select
                        id="summary-style"
                        value={style}
                        onChange={(e) => setStyle(e.target.value)}
                        className="ui-select"
                      >
                        {STYLES.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="summary-length" className="mb-1 block text-xs font-medium text-muted">
                        Length
                      </label>
                      <select
                        id="summary-length"
                        value={length}
                        onChange={(e) => setLength(e.target.value)}
                        className="ui-select"
                      >
                        {LENGTHS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleSummarize}
                    disabled={!canSummarize}
                    className="ui-btn-primary w-full"
                  >
                    {isSummarizing ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Summarizing…
                      </>
                    ) : (
                      'Summarize document'
                    )}
                  </button>

                  {hasActiveDocument && quickActions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {quickActions.map((act) => (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => {
                            setRagScope('document');
                            handleAsk(act.prompt);
                            setMobilePane('panel');
                          }}
                          className="rounded-[6px] border border-line bg-sidebar px-2.5 py-1.5 text-xs font-medium text-primary hover:border-[var(--text)]"
                        >
                          {act.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Result, loading, or empty state */}
                {isSummarizing ? (
                  <SummarySkeleton />
                ) : summaryResult ? (
                  <SummaryPanel
                    result={summaryResult}
                    onAskQuestion={(q) => {
                      handleAsk(q);
                      setMobilePane('panel');
                    }}
                    onNotify={addToast}
                  />
                ) : (
                  <div className="py-4">
                    <p className="font-doc text-base font-semibold text-primary">
                      No summary yet
                    </p>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted">
                      {hasActiveDocument
                        ? 'Choose a style and length above, then select Summarize document.'
                        : 'Upload a document, paste text, or try the sample on the left to get started.'}
                    </p>
                  </div>
                )}
              </div>
            ) : activeTab === 'chat' ? (
              <ChatPanel
                messages={chatMessages}
                suggestedQuestions={summaryResult?.suggestedQuestions || []}
                quickActions={quickActions}
                isAsking={isAsking}
                onSend={handleAsk}
                onClear={async () => {
                  setChatMessages([]);
                  setActiveCitationSpan(null);
                  if (summaryResult?.meta?.summaryId) {
                    try {
                      await clearSummaryChat(summaryResult.meta.summaryId);
                    } catch {
                      // Ignore
                    }
                  }
                }}
                hasDocument={hasActiveDocument}
                ragScope={ragScope}
                onRagScopeChange={setRagScope}
                onSelectCitationSpan={(span) => {
                  setActiveCitationSpan(span);
                  if (span) setMobilePane('document');
                }}
                kbCount={ragDocuments.length}
              />
            ) : activeTab === 'teach' ? (
              <TeachBackPanel
                hasDocument={hasActiveDocument}
                activeFileName={activeDocTitle || 'Document'}
                weakTopics={weakTopics}
                onEvaluate={handleEvaluateTeachBack}
                onMarkMastered={handleMarkWeakTopicMastered}
                onDeleteWeakTopic={handleDeleteWeakTopic}
                onHighlightSpan={(span) => {
                  setActiveCitationSpan(span);
                  if (span) setMobilePane('document');
                }}
              />
            ) : (
              <KnowledgeBasePanel
                documents={ragDocuments}
                hasActiveText={Boolean(activeSourceText && activeSourceText.trim().length >= 20)}
                activeFileName={
                  inputMode === 'paste' ? 'Pasted text' : documentData?.fileName || 'Document'
                }
                isIndexing={isIndexingRag}
                onIndexActive={handleIndexActiveDocument}
                onDeleteDoc={handleDeleteRagDoc}
                onAskKnowledgeBase={() => {
                  setRagScope('kb');
                  setActiveTab('chat');
                }}
              />
            )}
          </div>
        </aside>

        {/* Minimized right panel restore strip on desktop */}
        {rightPanelMode === 'minimized' && (
          <div className="hidden shrink-0 flex-col items-center border-l border-line bg-sidebar p-1.5 lg:flex">
            <button
              type="button"
              onClick={() => setRightPanelMode('normal')}
              className="ui-btn-icon"
              title="Restore panel"
              aria-label="Restore panel"
            >
              <PanelRightOpen className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      <HistoryDrawer
        open={historyOpen}
        items={history}
        onClose={() => setHistoryOpen(false)}
        onSelect={handleSelectHistory}
        onDelete={handleDeleteHistory}
        onClearAll={async () => {
          setHistory([]);
          try {
            await clearHistoryApi();
          } catch {
            // Ignore
          }
          addToast('Cleared summary history.', 'info');
        }}
      />

      <CommandPalette
        open={commandOpen}
        actions={commandActions}
        onClose={() => setCommandOpen(false)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
