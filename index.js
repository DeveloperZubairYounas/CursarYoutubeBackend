// index.js

const express = require("express");
const cors = require("cors");
const { spawn } = require("child_process");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

/**
 * Root route
 */
app.get("/", (req, res) => {
  res.send("✅ yt-dlp backend running");
});

/**
 * Health check (IMPORTANT for Render)
 */
app.get("/health", (req, res) => {
  res.json({
    ok: true,
    message: "Backend running",
  });
});

/**
 * Shared function to get video info
 */
function getVideoInfo(url) {
  return new Promise((resolve, reject) => {
    const ytDlp = spawn(
      "yt-dlp",
      [
        "-J",
        "--no-playlist",
        "--no-warnings",
        "--no-check-certificate",
        url,
      ],
      {
        env: { ...process.env, SSL_CERT_FILE: "/etc/ssl/certs/ca-certificates.crt" },
      }
    );

    let output = "";
    let errorOutput = "";

    ytDlp.stdout.on("data", (data) => (output += data.toString()));
    ytDlp.stderr.on("data", (data) => (errorOutput += data.toString()));

    ytDlp.on("close", (code) => {
      if (code !== 0) {
        console.error("yt-dlp error:", errorOutput);
        return reject("Failed to fetch video info");
      }

      try {
        const json = JSON.parse(output);

        let formats = (json.formats || [])
          .filter(
            (f) =>
              f.format_id &&
              (f.vcodec !== "none" || f.acodec !== "none")
          )
          .map((f) => ({
            formatId: f.format_id,
            quality:
              f.vcodec === "none"
                ? `${Math.round(f.abr || 0)} kbps (Audio)`
                : `${f.width || 0}x${f.height || 0}`,
            sizeMB: f.filesize
              ? (f.filesize / 1024 / 1024).toFixed(1)
              : "0",
            isAudio: f.vcodec === "none",
          }));

        formats.sort((a, b) => {
          if (a.isAudio && !b.isAudio) return 1;
          if (!a.isAudio && b.isAudio) return -1;
          return parseFloat(b.sizeMB) - parseFloat(a.sizeMB);
        });

        resolve({
          title: json.title,
          thumbnail: json.thumbnail,
          duration: json.duration,
          channel: json.uploader,
          formats,
        });
      } catch (err) {
        console.error("Parse error:", err);
        reject("Invalid yt-dlp response");
      }
    });
  });
}

/**
 * GET /info?url=
 */
app.get("/info", async (req, res) => {
  const url = req.query.url;

  if (!url) {
    return res.status(400).json({
      success: false,
      error: "Missing url parameter",
    });
  }

  try {
    const data = await getVideoInfo(url);
    res.json({
      success: true,
      ...data,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err,
    });
  }
});

/**
 * GET /qinfo?url=
 * (Flutter-compatible endpoint)
 */
app.get("/qinfo", async (req, res) => {
  const url = req.query.url;

  if (!url) {
    return res.status(400).json({
      success: false,
      error: "Missing url",
    });
  }

  try {
    const data = await getVideoInfo(url);

    res.json({
      success: true,
      ...data,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: err,
    });
  }
});

/**
 * GET /download?url=&format=
 */
app.get("/download", (req, res) => {
  const { url, format } = req.query;

  if (!url || !format) {
    return res.status(400).json({
      success: false,
      error: "Missing url or format parameter",
    });
  }

  res.setHeader("Content-Disposition", "attachment");
  res.setHeader("Content-Type", "application/octet-stream");

  const ytDlp = spawn(
    "yt-dlp",
    [
      "-f",
      format,
      "-o",
      "-",
      "--no-warnings",
      "--no-check-certificate",
      url,
    ],
    {
      env: { ...process.env, SSL_CERT_FILE: "/etc/ssl/certs/ca-certificates.crt" },
    }
  );

  ytDlp.stdout.pipe(res);

  ytDlp.stderr.on("data", (data) => {
    console.error(`yt-dlp error: ${data}`);
  });

  ytDlp.on("close", (code) => {
    if (code !== 0) {
      console.error("Download failed");
      res.end();
    }
  });
});

/**
 * Start server
 */
app.listen(PORT, () => {
  console.log(`✅ Server running on port ${PORT}`);
});
