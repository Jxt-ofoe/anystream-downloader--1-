import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import axios from "axios";
import * as cheerio from "cheerio";
import cors from "cors";

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json());

  // API Route: Multi-Source Video Extractor
  app.post("/api/extract", async (req, res) => {
    const { url } = req.body;

    if (!url) {
      return res.status(400).json({ error: "URL is required" });
    }

    try {
      let platform = "Unknown";
      let finalUrl = url;
      let title = "Video Content";
      let thumbnailUrl = "";
      const videos: { url: string; ext: string; quality?: string }[] = [];
      const audios: { url: string; ext: string; quality?: string }[] = [];
      const images: { url: string; ext: string; quality?: string }[] = [];

      // Detect Platform
      if (url.includes("pinterest.com") || url.includes("pin.it")) platform = "Pinterest";
      else if (url.includes("tiktok.com")) platform = "TikTok";
      else if (url.includes("instagram.com")) platform = "Instagram";
      else if (url.includes("facebook.com")) platform = "Facebook";
      else if (url.includes("twitter.com") || url.includes("x.com")) platform = "Twitter/X";

      // Generic Extraction for other platforms
      const initialResponse = await axios.get(url, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
          },
          timeout: 10000,
        });

        finalUrl = initialResponse.request.res.responseUrl || url;
        const html = initialResponse.data;
        const $ = cheerio.load(html);
        title = $("title").text() || "Video Content";

        // 2. Try to find ld+json metadata (Common for Pinterest, TikTok, etc.)
        $('script[type="application/ld+json"]').each((_, element) => {
          try {
            const json = JSON.parse($(element).html() || "{}");
            const items = Array.isArray(json) ? json : [json];
            
            for (const item of items) {
              const videoObj = item.video || (item["@type"] === "VideoObject" ? item : null);
              if (videoObj) {
                // Pinterest specific: look for variants in the JSON
                if (platform === "Pinterest" && videoObj.videoVariant) {
                  const variants = Array.isArray(videoObj.videoVariant) ? videoObj.videoVariant : [videoObj.videoVariant];
                  variants.forEach((v: any) => {
                    if (v.contentUrl && v.contentUrl.includes(".mp4")) {
                      videos.push({ 
                        url: v.contentUrl, 
                        ext: "mp4", 
                        quality: v.name || "HD" 
                      });
                    }
                  });
                }

                const vUrl = videoObj.contentUrl || videoObj.embedUrl;
                if (vUrl && !vUrl.includes(".m3u8")) {
                  videos.push({ url: vUrl, ext: "mp4", quality: "HD" });
                }
                
                thumbnailUrl = videoObj.thumbnailUrl || thumbnailUrl;
                if (videoObj.name) title = videoObj.name;
                
                // Look for audio in VideoObject if present
                if (videoObj.audio) {
                  audios.push({ url: videoObj.audio.contentUrl || videoObj.audio, ext: "mp3" });
                }
              }
            }
          } catch (e) { /* ignore */ }
        });

        // 3. Fallback: Open Graph Tags
        if (videos.length === 0) {
          const ogVideo = $('meta[property="og:video:secure_url"]').attr("content") || 
                          $('meta[property="og:video"]').attr("content") || 
                          $('meta[name="twitter:player:stream"]').attr("content") ||
                          $('meta[property="og:video:url"]').attr("content");
          if (ogVideo && !ogVideo.includes(".m3u8")) {
            videos.push({ url: ogVideo, ext: "mp4", quality: "Source" });
          }
        }

        if (!thumbnailUrl) {
          thumbnailUrl = $('meta[property="og:image"]').attr("content") || 
                         $('meta[name="twitter:image"]').attr("content") || "";
        }

        // 4. Direct <video> and <audio> tags
        if (videos.length === 0) {
          $("video source, video").each((_, el) => {
            const src = $(el).attr("src") || $(el).find("source").attr("src");
            const type = $(el).attr("type") || $(el).find("source").attr("type") || "";
            if (src && !src.includes(".m3u8")) {
              videos.push({ 
                url: src, 
                ext: type.includes("webm") ? "webm" : "mp4",
                quality: "Direct"
              });
            }
          });
        }

        // Look for direct audio tags and source tags
        $("audio source, audio, source").each((_, el) => {
          const src = $(el).attr("src");
          const type = $(el).attr("type") || "";
          if (src && (src.includes(".mp3") || src.includes(".wav") || src.includes(".m4a") || type.includes("audio"))) {
            audios.push({
              url: src,
              ext: src.includes(".wav") ? "wav" : (src.includes(".m4a") ? "m4a" : "mp3"),
              quality: "Detected Audio"
            });
          }
        });

        // Search for any audio-like URLs in the entire HTML (Regex fallback)
        const audioRegex = /https?:\/\/[^"'\s]+\.(mp3|wav|m4a|aac|ogg)(?:\?[^"'\s]*)?/gi;
        let match;
        const htmlString = initialResponse.data;
        while ((match = audioRegex.exec(htmlString)) !== null) {
          const audioUrl = match[0];
          // Avoid duplicates and thumbnails
          if (!audios.some(a => a.url === audioUrl) && !audioUrl.includes("thumb")) {
            const ext = match[1].toLowerCase();
            audios.push({
              url: audioUrl,
              ext: ext,
              quality: "Found in Page"
            });
          }
          if (audios.length > 10) break; // Limit
        }

        // Look for og:audio and twitter:audio
        const ogAudio = $('meta[property="og:audio"]').attr("content") || 
                        $('meta[property="og:audio:secure_url"]').attr("content") ||
                        $('meta[name="twitter:audio"]').attr("content");
        if (ogAudio) {
          audios.push({ url: ogAudio, ext: "mp3", quality: "Source Audio" });
        }

        // Look for images
        const ogImage = $('meta[property="og:image"]').attr("content") || 
                        $('meta[property="og:image:secure_url"]').attr("content") ||
                        $('meta[name="twitter:image"]').attr("content");
        if (ogImage) {
          images.push({ url: ogImage, ext: "jpg", quality: "High Res" });
        }

        // Pinterest specific image extraction
        if (platform === "Pinterest") {
          $('script[type="application/ld+json"]').each((_, element) => {
            try {
              const json = JSON.parse($(element).html() || "{}");
              if (json.image) {
                const imgUrl = typeof json.image === 'string' ? json.image : (json.image.url || json.image[0]);
                if (imgUrl) images.push({ url: imgUrl, ext: "jpg", quality: "Original" });
              }
            } catch (e) {}
          });

          // Deep search for video variants in script tags
          $('script').each((_, el) => {
            const content = $(el).html() || "";
            if (content.includes("video_list") || content.includes("V_720P")) {
              // Look for MP4 URLs using regex
              const mp4Regex = /https?:\/\/[^"'\s]+\.mp4(?:\?[^"'\s]*)?/gi;
              let mp4Match;
              while ((mp4Match = mp4Regex.exec(content)) !== null) {
                const mp4Url = mp4Match[0];
                if (!videos.some(v => v.url === mp4Url)) {
                  videos.push({ url: mp4Url, ext: "mp4", quality: mp4Url.includes("720") ? "720p" : "HD" });
                }
              }
            }
          });
        }

        // Fallback: Find large images on the page
        if (images.length === 0) {
          $("img").each((_, el) => {
            const src = $(el).attr("src");
            if (src && (src.startsWith("http") || src.startsWith("//"))) {
              // Simple heuristic: look for "large", "orig", "1080" in URL
              if (src.toLowerCase().includes("large") || src.toLowerCase().includes("orig") || src.toLowerCase().includes("1080")) {
                images.push({ url: src, ext: "jpg", quality: "Detected" });
              }
            }
          });
        }

        if (images.length === 0 && thumbnailUrl) {
          images.push({ url: thumbnailUrl, ext: "jpg", quality: "Thumbnail" });
        }

        // Special case for Instagram
        if (platform === "Instagram") {
          // Try to find the image in the meta tags first (most reliable if not blocked)
          const instaImage = $('meta[property="og:image"]').attr("content");
          if (instaImage) {
            images.push({ url: instaImage, ext: "jpg", quality: "High Res" });
          }

          const instaVideo = $('meta[property="og:video"]').attr("content") || 
                             $('meta[property="og:video:secure_url"]').attr("content");
          if (instaVideo) {
            videos.push({ url: instaVideo, ext: "mp4", quality: "HD" });
          }

          // Try to parse JSON data if meta tags are insufficient
          $('script').each((_, el) => {
            const content = $(el).html() || "";
            if (content.includes("window._sharedData") || content.includes("window.__additionalDataLoaded")) {
              try {
                // This is a bit hacky but can work for some Instagram pages
                const jsonStr = content.substring(content.indexOf('{'), content.lastIndexOf('}') + 1);
                const data = JSON.parse(jsonStr);
                
                // Deep search for display_url or video_url
                const findMedia = (obj: any) => {
                  if (!obj || typeof obj !== 'object') return;
                  if (obj.display_url) images.push({ url: obj.display_url, ext: "jpg", quality: "Original" });
                  if (obj.video_url) videos.push({ url: obj.video_url, ext: "mp4", quality: "HD" });
                  
                  for (const key in obj) {
                    findMedia(obj[key]);
                  }
                };
                findMedia(data);
              } catch (e) {}
            }
          });
        }

        // Special case for TikTok
        if (platform === "TikTok") {
          const scriptData = $('#__UNIVERSAL_DATA_FOR_REA_T_HYDRATION__').html();
          if (scriptData) {
            try {
              const data = JSON.parse(scriptData);
              const itemStruct = data.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
              const videoData = itemStruct?.video;
              const musicData = itemStruct?.music;

              if (videoData) {
                // TikTok's playAddr is the high-quality stream, often without watermark
                // We'll prioritize this and label it clearly
                if (videoData.playAddr) {
                  videos.push({ 
                    url: videoData.playAddr, 
                    ext: "mp4", 
                    quality: "No Watermark (HD)" 
                  });
                }
                
                // Sometimes the no-watermark URL is hidden in the bitRate list
                if (videoData.bitRate && Array.isArray(videoData.bitRate)) {
                  videoData.bitRate.forEach((br: any) => {
                    if (br.playAddr && br.playAddr.url_list && br.playAddr.url_list[0]) {
                      const brUrl = br.playAddr.url_list[0];
                      if (!videos.some(v => v.url === brUrl)) {
                        videos.push({
                          url: brUrl,
                          ext: "mp4",
                          quality: `No Watermark (${br.gearName || 'HD'})`
                        });
                      }
                    }
                  });
                }

                if (videoData.downloadAddr) {
                  videos.push({ 
                    url: videoData.downloadAddr, 
                    ext: "mp4", 
                    quality: "Standard (With Watermark)" 
                  });
                }
                thumbnailUrl = videoData.cover || thumbnailUrl;
              }
              if (musicData && musicData.playUrl) {
                audios.push({ url: musicData.playUrl, ext: "mp3", quality: musicData.title || "Audio" });
              }
            } catch (e) { /* ignore */ }
          }
          
          // Fallback: Try to find the video ID and use a direct link pattern
          const tiktokIdMatch = url.match(/\/video\/(\d+)/);
          if (tiktokIdMatch && videos.length === 0) {
            // If we have an ID, we could potentially use a direct API call here
            // For now, we rely on the script data extraction above
          }
        }

      if (!thumbnailUrl && images.length > 0) {
        thumbnailUrl = images[0].url;
      }

      // If no audio is found but video is found, add the video URL as a "Video Audio" option
      // This works for many browsers/players that can treat MP4 as audio
      if (audios.length === 0 && videos.length > 0) {
        videos.forEach(v => {
          audios.push({
            url: v.url,
            ext: "mp3", // We label it as mp3 for the user, though it's technically the video stream
            quality: "Audio from Video"
          });
        });
      }

      // Deduplicate and filter
      const uniqueVideos = Array.from(new Map(videos.map(v => [v.url, v])).values());
      const uniqueAudios = Array.from(new Map(audios.map(a => [a.url, a])).values());
      const uniqueImages = Array.from(new Map(images.map(i => [i.url, i])).values());

      if (uniqueVideos.length === 0 && uniqueAudios.length === 0 && uniqueImages.length === 0) {
        return res.status(404).json({ 
          error: `Could not find any downloadable media on this ${platform !== "Unknown" ? platform : "page"}.`,
          platform 
        });
      }

      res.json({
        videos: uniqueVideos,
        audios: uniqueAudios,
        images: uniqueImages,
        thumbnailUrl,
        title: title.trim(),
        sourceUrl: finalUrl,
        platform
      });
    } catch (error: any) {
      console.error("Extraction error:", error.message);
      res.status(500).json({ error: "Failed to fetch or parse the page. The site might be blocking access or the URL is invalid." });
    }
  });

  // API Route: Proxy Download to force attachment
  app.get("/api/proxy-download", async (req, res) => {
    const { url, filename } = req.query;

    if (!url || typeof url !== "string") {
      return res.status(400).send("URL is required");
    }

    try {
      const response = await axios({
        method: "get",
        url: url,
        responseType: "stream",
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36",
        },
      });

      let contentType = response.headers["content-type"];
      if (url.toLowerCase().includes(".mp4") && (!contentType || contentType === "application/octet-stream")) {
        contentType = "video/mp4";
      }
      
      if (contentType) {
        res.setHeader("Content-Type", contentType);
      }
      
      let safeFilename = filename ? String(filename) : "download";
      // Add extension if missing or incorrect
      if (contentType) {
        if (contentType.includes("video/mp4") && !safeFilename.endsWith(".mp4")) safeFilename += ".mp4";
        else if (contentType.includes("audio/mpeg") && !safeFilename.endsWith(".mp3")) safeFilename += ".mp3";
        else if (contentType.includes("image/jpeg") && !safeFilename.endsWith(".jpg")) safeFilename += ".jpg";
        else if (contentType.includes("image/png") && !safeFilename.endsWith(".png")) safeFilename += ".png";
        else if (contentType.includes("video/webm") && !safeFilename.endsWith(".webm")) safeFilename += ".webm";
      }

      res.setHeader("Content-Disposition", `attachment; filename="${safeFilename}"`);
      
      response.data.pipe(res);
    } catch (error: any) {
      console.error("Proxy download error:", error.message);
      res.status(500).send("Failed to download file");
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
