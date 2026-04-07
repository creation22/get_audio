const cloudinary = require("cloudinary").v2;
const fs = require("fs");
const path = require("path");

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME || "YOUR_CLOUD_NAME",
  api_key: process.env.CLOUDINARY_API_KEY || "YOUR_API_KEY",
  api_secret: process.env.CLOUDINARY_API_SECRET || "YOUR_API_SECRET",
});

const AUDIO_DIR = path.join(__dirname, "suhani_mp3");
const CLOUDINARY_FOLDER = "suhani_mp3";
const CONCURRENCY = 5;
const LOG_FILE = path.join(__dirname, "upload_log.json");

function loadLog() {
  if (fs.existsSync(LOG_FILE)) {
    return JSON.parse(fs.readFileSync(LOG_FILE, "utf8"));
  }
  return { uploaded: [], failed: [] };
}

function saveLog(log) {
  fs.writeFileSync(LOG_FILE, JSON.stringify(log, null, 2));
}

async function uploadFile(filePath, log) {
  const filename = path.basename(filePath, ".mp3");
  const publicId = `${CLOUDINARY_FOLDER}/${filename}`;

  if (log.uploaded.includes(publicId)) {
    return { status: "skipped", publicId };
  }

  try {
    const result = await cloudinary.uploader.upload(filePath, {
      resource_type: "audio",
      public_id: publicId,
      overwrite: false,
      invalidate: true,
    });
    log.uploaded.push(publicId);
    return { status: "ok", publicId, url: result.secure_url };
  } catch (err) {
    const entry = { publicId, error: err.message };
    log.failed.push(entry);
    return { status: "error", publicId, error: err.message };
  }
}

async function runPool(tasks, concurrency) {
  const results = [];
  let index = 0;

  async function worker() {
    while (index < tasks.length) {
      const current = index++;
      results[current] = await tasks[current]();
    }
  }

  const workers = Array.from({ length: concurrency }, () => worker());
  await Promise.all(workers);
  return results;
}

async function main() {
  const files = fs
    .readdirSync(AUDIO_DIR)
    .filter((f) => f.endsWith(".mp3"))
    .map((f) => path.join(AUDIO_DIR, f));

  const log = loadLog();
  const total = files.length;
  let done = 0;

  console.log(`Found ${total} MP3 files. Starting upload to Cloudinary...\n`);

  const tasks = files.map((filePath) => async () => {
    const result = await uploadFile(filePath, log);
    done++;
    const pct = ((done / total) * 100).toFixed(1);

    if (result.status === "ok") {
      console.log(`[${done}/${total}] (${pct}%) OK  → ${result.publicId}`);
    } else if (result.status === "skipped") {
      console.log(`[${done}/${total}] (${pct}%) SKIP → ${result.publicId}`);
    } else {
      console.error(`[${done}/${total}] (${pct}%) ERR  → ${result.publicId}: ${result.error}`);
    }

    saveLog(log);
    return result;
  });

  await runPool(tasks, CONCURRENCY);

  console.log("\n── Summary ───────────────────────────────────────────");
  console.log(`Uploaded : ${log.uploaded.length}`);
  console.log(`Failed   : ${log.failed.length}`);
  if (log.failed.length > 0) {
    console.log("\nFailed files:");
    log.failed.forEach((f) => console.log(`  ${f.publicId} — ${f.error}`));
  }
  console.log(`\nLog saved to: ${LOG_FILE}`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
