import { useState, FormEvent, useEffect } from 'react';
import { Download, Link as LinkIcon, Loader2, Play, AlertCircle, CheckCircle2, Moon, Sun, Music, Video, FileVideo, History, Trash2, ExternalLink, Image as ImageIcon } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface MediaFormat {
  url: string;
  ext: string;
  quality?: string;
}

interface VideoData {
  videos: MediaFormat[];
  audios: MediaFormat[];
  images: MediaFormat[];
  thumbnailUrl: string;
  title: string;
  sourceUrl: string;
  platform: string;
}

interface HistoryItem {
  id: string;
  title: string;
  thumbnailUrl: string;
  platform: string;
  sourceUrl: string;
  timestamp: number;
}

export default function App() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [videoData, setVideoData] = useState<VideoData | null>(null);
  const [selectedFormat, setSelectedFormat] = useState<MediaFormat | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('downloadHistory');
      return saved ? JSON.parse(saved) : [];
    }
    return [];
  });
  const [darkMode, setDarkMode] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('darkMode') === 'true' || 
             window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  useEffect(() => {
    console.log('Dark mode changed:', darkMode);
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    localStorage.setItem('darkMode', darkMode.toString());
  }, [darkMode]);

  useEffect(() => {
    localStorage.setItem('downloadHistory', JSON.stringify(history));
  }, [history]);

  const handleExtract = async (e: FormEvent) => {
    e.preventDefault();
    if (!url) return;

    setLoading(true);
    setError(null);
    setVideoData(null);
    setSelectedFormat(null);

    try {
      const response = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });

      const data = await response.json();

      if (!response.ok) {
        let errorMessage = data.error || 'Failed to extract video';
        throw new Error(errorMessage);
      }

      // Sort formats by quality
      const sortFormats = (formats: MediaFormat[], type: 'video' | 'audio' | 'image') => {
        return [...formats].sort((a, b) => {
          const qA = (a.quality || '').toLowerCase();
          const qB = (b.quality || '').toLowerCase();

          if (type === 'video') {
            // Prioritize No Watermark
            const aNoWatermark = qA.includes('no watermark');
            const bNoWatermark = qB.includes('no watermark');
            if (aNoWatermark && !bNoWatermark) return -1;
            if (!aNoWatermark && bNoWatermark) return 1;

            // Prioritize resolution/quality keywords
            const getScore = (q: string) => {
              if (q.includes('4k') || q.includes('2160p')) return 100;
              if (q.includes('2k') || q.includes('1440p')) return 90;
              if (q.includes('1080p')) return 80;
              if (q.includes('720p')) return 70;
              if (q.includes('hd')) return 60;
              if (q.includes('source')) return 50;
              if (q.includes('direct')) return 40;
              return 0;
            };
            return getScore(qB) - getScore(qA);
          }

          if (type === 'audio') {
            const getScore = (q: string) => {
              if (q.includes('source')) return 100;
              if (q.includes('detected')) return 80;
              if (q.includes('found')) return 60;
              if (q.includes('audio from video')) return 40;
              return 0;
            };
            return getScore(qB) - getScore(qA);
          }

          if (type === 'image') {
            const getScore = (q: string) => {
              if (q.includes('original')) return 100;
              if (q.includes('high res')) return 80;
              if (q.includes('detected')) return 60;
              if (q.includes('thumbnail')) return 40;
              return 0;
            };
            return getScore(qB) - getScore(qA);
          }

          return 0;
        });
      };

      const sortedData = {
        ...data,
        videos: sortFormats(data.videos || [], 'video'),
        audios: sortFormats(data.audios || [], 'audio'),
        images: sortFormats(data.images || [], 'image'),
      };

      setVideoData(sortedData);
      
      // Add to history
      const newHistoryItem: HistoryItem = {
        id: Math.random().toString(36).substr(2, 9),
        title: data.title,
        thumbnailUrl: data.thumbnailUrl,
        platform: data.platform,
        sourceUrl: url,
        timestamp: Date.now(),
      };
      
      setHistory(prev => {
        // Remove duplicate if it exists (by URL)
        const filtered = prev.filter(item => item.sourceUrl !== url);
        return [newHistoryItem, ...filtered].slice(0, 20); // Keep last 20
      });

      // Default to the best quality format available
      if (sortedData.videos.length > 0) {
        setSelectedFormat(sortedData.videos[0]);
      } else if (sortedData.audios.length > 0) {
        setSelectedFormat(sortedData.audios[0]);
      } else if (sortedData.images && sortedData.images.length > 0) {
        setSelectedFormat(sortedData.images[0]);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = (formatOverride?: MediaFormat) => {
    const format = formatOverride || selectedFormat;
    if (!format || !videoData) return;
    
    const extension = format.ext || 'mp4';
    // Clean title and ensure it's not too long
    const cleanTitle = videoData.title
      .replace(/[^a-z0-9]/gi, '_')
      .replace(/_+/g, '_')
      .substring(0, 50)
      .toLowerCase();
    
    const fileName = `${cleanTitle || 'download'}.${extension}`;
    
    // Use proxy endpoint to force download as attachment
    const proxyUrl = `/api/proxy-download?url=${encodeURIComponent(format.url)}&filename=${encodeURIComponent(fileName)}`;
    
    const link = document.createElement('a');
    link.href = proxyUrl;
    link.setAttribute('download', fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const clearHistory = () => {
    setHistory([]);
  };

  const loadFromHistory = (item: HistoryItem) => {
    setUrl(item.sourceUrl);
    // Trigger a fresh extraction to get fresh URLs
    const fakeEvent = { preventDefault: () => {} } as FormEvent;
    // We need to use a timeout to ensure setUrl has updated the state if we were to call handleExtract directly
    // But since handleExtract uses the 'url' state, we can just call it after setUrl
  };

  useEffect(() => {
    // If url was set from history, trigger extraction
    if (url && history.some(h => h.sourceUrl === url) && !loading && !videoData) {
      // This is a bit hacky, better to have a separate function
    }
  }, [url]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-50 transition-colors duration-300">
      {/* Header */}
        <header className="border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md sticky top-0 z-10 transition-colors">
          <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center">
                <Download className="w-5 h-5 text-white" />
              </div>
              <span className="font-display font-bold text-xl tracking-tight">AnyStream</span>
            </div>
            
            <div className="flex items-center gap-4">
              <button
                onClick={() => setDarkMode(!darkMode)}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-all"
                aria-label="Toggle Dark Mode"
              >
                {darkMode ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-5xl mx-auto px-4 py-12 w-full">
          <div className="text-center mb-8 md:mb-12">
            <motion.h1 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-3xl md:text-5xl font-display font-bold text-slate-900 dark:text-white mb-4 px-2"
            >
              Universal Video Downloader
            </motion.h1>
            <motion.p 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="text-base md:text-lg text-slate-600 dark:text-slate-400 max-w-2xl mx-auto px-4"
            >
              Download videos, audio (MP3/WAV), or photos from Pinterest, TikTok, Instagram, and more.
            </motion.p>
          </div>

          {/* Input Section */}
          <section className="max-w-3xl mx-auto mb-10 md:mb-16">
            <form onSubmit={handleExtract} className="flex flex-col sm:relative group">
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-4 flex items-center pointer-events-none">
                  <LinkIcon className="w-5 h-5 text-slate-400 group-focus-within:text-indigo-500 transition-colors" />
                </div>
                <input
                  type="url"
                  placeholder="Paste link here..."
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  className="w-full pl-12 pr-4 sm:pr-44 py-4 bg-white dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-2xl focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/10 outline-none transition-all text-base md:text-lg shadow-sm dark:text-white"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="mt-3 sm:mt-0 sm:absolute sm:right-2 sm:top-2 sm:bottom-2 px-6 py-4 sm:py-0 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 text-white font-semibold rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-600/20 active:scale-[0.98]"
              >
                {loading ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <>
                    <span className="whitespace-nowrap">Extract & Download</span>
                    <Download className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <AnimatePresence>
              {error && (
                <motion.div 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="mt-4 p-4 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/30 rounded-xl flex items-center gap-3 text-red-700 dark:text-red-400"
                >
                  <AlertCircle className="w-5 h-5 flex-shrink-0" />
                  <p className="text-sm font-medium">{error}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </section>

          {/* Result Section */}
          <AnimatePresence>
            {videoData && (
              <motion.section 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="max-w-5xl mx-auto grid lg:grid-cols-[1fr_1.5fr] gap-8 bg-white dark:bg-slate-900 p-6 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-xl mb-12"
              >
                <div className="relative aspect-[9/16] lg:aspect-auto lg:h-[450px] bg-slate-100 dark:bg-slate-800 rounded-2xl overflow-hidden group">
                  <img 
                    src={videoData.thumbnailUrl} 
                    alt="Video Thumbnail" 
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                  {(videoData.videos.length > 0 || videoData.audios.length > 0) && (
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-black/40 transition-colors flex items-center justify-center">
                      <Play className="w-16 h-16 text-white/80 drop-shadow-lg" />
                    </div>
                  )}
                  {videoData.videos.length === 0 && videoData.audios.length === 0 && videoData.images.length > 0 && (
                    <div className="absolute inset-0 bg-black/10 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                      <ImageIcon className="w-16 h-16 text-white/80 drop-shadow-lg" />
                    </div>
                  )}
                </div>

                <div className="flex flex-col p-2 sm:p-0">
                  <div className="mb-6">
                    <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 mb-2">
                      <CheckCircle2 className="w-5 h-5" />
                      <span className="text-xs sm:text-sm font-bold uppercase tracking-wider">Ready from {videoData.platform}</span>
                    </div>
                    <h2 className="text-xl sm:text-2xl font-display font-bold text-slate-900 dark:text-white line-clamp-2 mb-2">
                      {videoData.title}
                    </h2>
                  </div>

                    <div className="flex-1 space-y-6 sm:space-y-8">
                      <div className="p-4 bg-indigo-50 dark:bg-indigo-900/10 border border-indigo-100 dark:border-indigo-900/20 rounded-2xl">
                        <p className="text-sm text-indigo-700 dark:text-indigo-400 font-medium flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                          Content extracted. Choose a format below.
                        </p>
                      </div>

                      {/* Video Formats */}
                      {videoData.videos.length > 0 && (
                        <div>
                          <h3 className="text-xs sm:text-sm font-bold text-slate-400 uppercase tracking-wider mb-4 flex items-center gap-2">
                            <Video className="w-4 h-4" />
                            Video Formats
                          </h3>
                          <div className="grid grid-cols-1 gap-3">
                            {videoData.videos.map((v, i) => (
                              <div
                                key={`v-${i}`}
                                className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-2xl border-2 border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 hover:border-indigo-500/30 transition-all group gap-4"
                              >
                                <div className="flex items-center gap-4">
                                  <div className="w-10 h-10 bg-white dark:bg-slate-900 rounded-xl flex items-center justify-center shadow-sm flex-shrink-0">
                                    {v.ext === 'webm' ? <FileVideo className="w-5 h-5 text-slate-500" /> : <Video className="w-5 h-5 text-indigo-500" />}
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <p className="font-bold dark:text-white uppercase text-sm sm:text-base">{v.ext}</p>
                                      {i === 0 && (
                                        <span className="px-2 py-0.5 bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 text-[10px] font-bold rounded-full border border-indigo-200 dark:border-indigo-800/50">
                                          Best Quality
                                        </span>
                                      )}
                                      {v.quality?.toLowerCase().includes('no watermark') && (
                                        <span className="px-2 py-0.5 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold rounded-full border border-emerald-200 dark:border-emerald-800/50">
                                          No Watermark
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs text-slate-500">{v.quality || 'Standard Quality'}</p>
                                  </div>
                                </div>
                                <button
                                  onClick={() => {
                                    setSelectedFormat(v);
                                    setTimeout(() => handleDownload(v), 0);
                                  }}
                                  className="flex items-center justify-center gap-2 px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold rounded-xl transition-all shadow-lg shadow-indigo-600/20 active:scale-95 w-full sm:w-auto"
                                >
                                  <Download className="w-4 h-4" />
                                  Save Video
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Audio Formats */}
                      {videoData.audios.length > 0 && (
                        <div>
                          <h3 className="text-xs sm:text-sm font-bold text-slate-400 uppercase tracking-wider mb-4 flex items-center gap-2">
                            <Music className="w-4 h-4" />
                            Audio Formats
                          </h3>
                          <div className="grid grid-cols-1 gap-3">
                            {videoData.audios.map((a, i) => (
                              <div
                                key={`a-${i}`}
                                className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-2xl border-2 border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 hover:border-emerald-500/30 transition-all group gap-4"
                              >
                                <div className="flex items-center gap-4">
                                  <div className="w-10 h-10 bg-white dark:bg-slate-900 rounded-xl flex items-center justify-center shadow-sm flex-shrink-0">
                                    <Music className="w-5 h-5 text-emerald-500" />
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <p className="font-bold dark:text-white uppercase text-sm sm:text-base">{a.ext} <span className="text-[10px] sm:text-xs font-medium text-slate-400 ml-1">({a.quality || 'High Quality'})</span></p>
                                      {i === 0 && (
                                        <span className="px-2 py-0.5 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold rounded-full border border-emerald-200 dark:border-emerald-800/50">
                                          Best
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs text-slate-500">Audio only</p>
                                  </div>
                                </div>
                                <button
                                  onClick={() => {
                                    setSelectedFormat(a);
                                    setTimeout(() => handleDownload(a), 0);
                                  }}
                                  className="flex items-center justify-center gap-2 px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-xl transition-all shadow-lg shadow-emerald-600/20 active:scale-95 w-full sm:w-auto"
                                >
                                  <Download className="w-4 h-4" />
                                  Save MP3
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Photo Formats */}
                      {videoData.images && videoData.images.length > 0 && (
                        <div>
                          <h3 className="text-xs sm:text-sm font-bold text-slate-400 uppercase tracking-wider mb-4 flex items-center gap-2">
                            <ImageIcon className="w-4 h-4" />
                            Photo Formats
                          </h3>
                          <div className="grid grid-cols-1 gap-3">
                            {videoData.images.map((img, i) => (
                              <div
                                key={`img-${i}`}
                                className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-2xl border-2 border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 hover:border-blue-500/30 transition-all group gap-4"
                              >
                                <div className="flex items-center gap-4">
                                  <div className="w-10 h-10 bg-white dark:bg-slate-900 rounded-xl flex items-center justify-center shadow-sm flex-shrink-0">
                                    <ImageIcon className="w-5 h-5 text-blue-500" />
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <p className="font-bold dark:text-white uppercase text-sm sm:text-base">{img.ext} <span className="text-[10px] sm:text-xs font-medium text-slate-400 ml-1">({img.quality || 'High Res'})</span></p>
                                      {i === 0 && (
                                        <span className="px-2 py-0.5 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 text-[10px] font-bold rounded-full border border-blue-200 dark:border-blue-800/50">
                                          Best
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-xs text-slate-500">Static image</p>
                                  </div>
                                </div>
                                <button
                                  onClick={() => {
                                    setSelectedFormat(img);
                                    setTimeout(() => handleDownload(img), 0);
                                  }}
                                  className="flex items-center justify-center gap-2 px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-xl transition-all shadow-lg shadow-blue-600/20 active:scale-95 w-full sm:w-auto"
                                >
                                  <Download className="w-4 h-4" />
                                  Save Photo
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                </div>
              </motion.section>
            )}
          </AnimatePresence>

          {/* History Section */}
          <AnimatePresence>
            {history.length > 0 && (
              <motion.section
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="max-w-5xl mx-auto mb-12"
              >
                <div className="flex items-center justify-between mb-6">
                  <div className="flex items-center gap-2">
                    <History className="w-5 h-5 text-indigo-500" />
                    <h2 className="text-xl font-display font-bold dark:text-white">Recent History</h2>
                  </div>
                  <button 
                    onClick={clearHistory}
                    className="flex items-center gap-2 text-sm text-slate-400 hover:text-red-500 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                    Clear History
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {history.map((item) => (
                    <motion.div
                      key={item.id}
                      layout
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden group hover:shadow-lg transition-all"
                    >
                      <div className="relative aspect-video overflow-hidden">
                        <img 
                          src={item.thumbnailUrl} 
                          alt={item.title}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          referrerPolicy="no-referrer"
                        />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                          <button 
                            onClick={() => {
                              setUrl(item.sourceUrl);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="p-2 bg-white text-indigo-600 rounded-full hover:bg-indigo-50 transition-colors"
                            title="Extract & Download"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          <a 
                            href={item.sourceUrl} 
                            target="_blank" 
                            rel="noopener noreferrer"
                            className="p-2 bg-white text-slate-600 rounded-full hover:bg-slate-50 transition-colors"
                            title="Open original"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        </div>
                      </div>
                      <div className="p-3">
                        <p className="text-xs font-bold text-indigo-500 uppercase mb-1">{item.platform}</p>
                        <h3 className="text-sm font-bold dark:text-white line-clamp-1 mb-1" title={item.title}>
                          {item.title}
                        </h3>
                        <p className="text-[10px] text-slate-400">
                          {new Date(item.timestamp).toLocaleDateString()}
                        </p>
                      </div>
                    </motion.div>
                  ))}
                </div>
              </motion.section>
            )}
          </AnimatePresence>

          {/* Features Section */}
          {!videoData && !loading && (
            <>
              <section className="max-w-3xl mx-auto mb-16 p-8 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm">
                <h2 className="text-xl font-display font-bold mb-6 flex items-center gap-2">
                  <Play className="w-5 h-5 text-indigo-600" />
                  How to Download
                </h2>
                <div className="space-y-6">
                  <div className="flex gap-4">
                    <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold flex-shrink-0">1</div>
                    <div>
                      <p className="font-bold mb-1">Copy the Link</p>
                      <p className="text-sm text-slate-500">Go to TikTok, Pinterest, or Instagram and copy the URL of the post you want.</p>
                    </div>
                  </div>
                  <div className="flex gap-4">
                    <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold flex-shrink-0">2</div>
                    <div>
                      <p className="font-bold mb-1">Paste & Extract</p>
                      <p className="text-sm text-slate-500">Paste the link into the box above and click the "Extract" button.</p>
                    </div>
                  </div>
                  <div className="flex gap-4">
                    <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold flex-shrink-0">3</div>
                    <div>
                      <p className="font-bold mb-1">Save to Device</p>
                      <p className="text-sm text-slate-500">Choose your preferred format (Video, MP3, or Photo) and click "Save" to download directly.</p>
                    </div>
                  </div>
                </div>
                
                <div className="mt-8 pt-6 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">Troubleshooting</p>
                  <ul className="text-xs text-slate-500 space-y-2 list-disc pl-4">
                    <li>If a video won't play, try downloading the **HD** or **Standard** variant instead of a "Direct" link.</li>
                    <li>For Pinterest, we automatically filter out unplayable formats (like .m3u8) to ensure you get a real MP4.</li>
                    <li>If you only see "Audio from Video", the platform doesn't provide a separate MP3 file.</li>
                  </ul>
                </div>
              </section>

              <section className="mt-12 mb-24">
                <h2 className="text-center text-sm font-bold uppercase tracking-[0.2em] text-slate-400 mb-8">Supported Platforms</h2>
                <div className="flex flex-wrap justify-center gap-4 md:gap-8 opacity-60 grayscale hover:grayscale-0 transition-all duration-500">
                  {['Pinterest', 'TikTok', 'Instagram', 'Facebook', 'Twitter'].map((p) => (
                    <div key={p} className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-900 rounded-full border border-slate-200 dark:border-slate-800 shadow-sm">
                      <span className="font-display font-semibold text-slate-600 dark:text-slate-400">{p}</span>
                    </div>
                  ))}
                  <div className="flex items-center gap-2 px-4 py-2 bg-indigo-50 dark:bg-indigo-900/20 rounded-full border border-indigo-100 dark:border-indigo-900/30 shadow-sm">
                    <span className="font-display font-semibold text-indigo-600 dark:text-indigo-400">& More</span>
                  </div>
                </div>
              </section>

              <section className="grid md:grid-cols-3 gap-8">
                <div className="p-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
                  <div className="w-12 h-12 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded-xl flex items-center justify-center mb-4">
                    <Download className="w-6 h-6" />
                  </div>
                  <h3 className="font-display font-bold text-lg mb-2 dark:text-white">Multiple Formats</h3>
                  <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">
                    Choose between MP4, WebM, or Audio-only downloads depending on your needs.
                  </p>
                </div>
                <div className="p-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
                  <div className="w-12 h-12 bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 rounded-xl flex items-center justify-center mb-4">
                    <Loader2 className="w-6 h-6" />
                  </div>
                  <h3 className="font-display font-bold text-lg mb-2 dark:text-white">Fast Extraction</h3>
                  <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">
                    Our optimized backend extracts video links in seconds, saving you time and effort.
                  </p>
                </div>
                <div className="p-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-sm">
                  <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 rounded-xl flex items-center justify-center mb-4">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h3 className="font-display font-bold text-lg mb-2 dark:text-white">No Watermarks</h3>
                  <p className="text-slate-500 dark:text-slate-400 text-sm leading-relaxed">
                    Automatically detects and extracts high-definition TikTok videos without the floating watermark.
                  </p>
                </div>
              </section>
            </>
          )}
        </main>

        <footer className="py-8 border-t border-slate-200 dark:border-slate-800 mt-auto">
          <div className="max-w-5xl mx-auto px-4 flex flex-col md:flex-row items-center justify-between gap-4 text-slate-400 dark:text-slate-500 text-sm">
            <p>© 2026 AnyStream Downloader. Not affiliated with any social platform.</p>
            <div className="flex gap-6">
              <a href="#" className="hover:text-slate-600 dark:hover:text-slate-300">Privacy Policy</a>
              <a href="#" className="hover:text-slate-600 dark:hover:text-slate-300">Terms of Service</a>
              <a href="#" className="hover:text-slate-600 dark:hover:text-slate-300">Contact</a>
            </div>
          </div>
        </footer>
      </div>
    );
  }
