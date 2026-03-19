const express = require('express');
const multer = require('multer');
const Groq = require('groq-sdk');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const app = express();
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const frontendOrigin = process.env.FRONTEND_ORIGIN || 'http://localhost:5173';
const port = Number(process.env.PORT) || 5000;

const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
}

app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', frontendOrigin);
    res.header('Vary', 'Origin');
    res.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
        return res.sendStatus(204);
    }

    next();
});

const allowedExtensions = new Set([
    '.aac', '.amr', '.flac', '.m4a', '.mp3', '.mp4', '.mpeg', '.mpga', '.oga', '.ogg', '.opus', '.wav', '.webm', '.wma'
]);
const mimeToExt = {
    'audio/webm': '.webm',
    'video/webm': '.webm',
    'audio/wav': '.wav',
    'audio/x-wav': '.wav',
    'audio/aac': '.aac',
    'audio/amr': '.amr',
    'audio/mpeg': '.mp3',
    'audio/mp3': '.mp3',
    'audio/ogg': '.ogg',
    'audio/oga': '.oga',
    'audio/opus': '.opus',
    'audio/flac': '.flac',
    'audio/mp4': '.m4a',
    'video/mp4': '.mp4',
    'audio/x-ms-wma': '.wma',
    'audio/wma': '.wma'
};

const isSupportedAudioFile = (file) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    return allowedExtensions.has(ext) || Boolean(mimeToExt[file.mimetype]);
};

const storage = multer.diskStorage({
    destination: uploadsDir,
    filename: (req, file, cb) => {
        const originalExt = path.extname(file.originalname || '').toLowerCase();
        const ext = allowedExtensions.has(originalExt) ? originalExt : (mimeToExt[file.mimetype] || '.webm');
        cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`);
    }
});

const upload = multer({
    storage,
    limits: {
        fileSize: 25 * 1024 * 1024
    },
    fileFilter: (req, file, cb) => {
        if (!isSupportedAudioFile(file)) {
            return cb(new Error(`Unsupported audio format. Supported formats: ${Array.from(allowedExtensions).join(', ')}`));
        }

        cb(null, true);
    }
});

const uploadAudio = upload.fields([
    { name: 'file', maxCount: 1 },
    { name: 'audio', maxCount: 1 }
]);

app.get('/api/transcribe/formats', (req, res) => {
    res.json({
        supportedFormats: Array.from(allowedExtensions).sort()
    });
});

app.post('/api/transcribe', uploadAudio, async (req, res) => {
    const audioFile = req.files?.file?.[0] || req.files?.audio?.[0];

    if (!audioFile) {
        return res.status(400).json({ error: 'No audio file received. Use form-data field name "file" or "audio".' });
    }

    try {
        const transcription = await groq.audio.transcriptions.create({
            file: fs.createReadStream(audioFile.path),
            model: "whisper-large-v3-turbo", // Fastest version
            response_format: "text",
        });

        res.json({
            text: transcription,
            fileName: audioFile.originalname,
            mimeType: audioFile.mimetype
        });
    } catch (error) {
        console.error(error);
        const status = Number.isInteger(error?.status) ? error.status : 500;
        const message = error?.error?.error?.message || error?.message || 'Transcription failed';
        res.status(status).json({ error: message });
    } finally {
        // Always remove temp file regardless of success/failure.
        if (audioFile && audioFile.path) {
            fs.promises.unlink(audioFile.path).catch(() => {});
        }
    }
});

app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(400).json({ error: 'File is too large. Maximum size is 25MB.' });
        }

        return res.status(400).json({ error: err.message });
    }

    if (err) {
        return res.status(400).json({ error: err.message || 'Upload failed' });
    }

    next();
});

app.listen(port, () => console.log(`Server running on port ${port}`));