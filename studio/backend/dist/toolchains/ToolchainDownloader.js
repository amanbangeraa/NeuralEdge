"use strict";
/**
 * ToolchainDownloader Utility
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.ToolchainDownloader = void 0;
const http = __importStar(require("http"));
const https = __importStar(require("https"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const os = __importStar(require("os"));
class ToolchainDownloader {
    static async downloadFile(url, targetFilename, onProgress) {
        const tempDir = path.join(os.tmpdir(), 'neuraledge-studio-toolchains');
        if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir, { recursive: true });
        }
        const destination = path.join(tempDir, targetFilename);
        const fileStream = fs.createWriteStream(destination);
        return new Promise((resolve, reject) => {
            onProgress?.(5, `Connecting to download mirror for ${targetFilename}...`);
            const requestModule = url.startsWith('https') ? https : http;
            const request = requestModule.get(url, (response) => {
                if (response.statusCode === 301 || response.statusCode === 302) {
                    const redirectUrl = response.headers.location;
                    if (redirectUrl) {
                        fileStream.close();
                        return resolve(ToolchainDownloader.downloadFile(redirectUrl, targetFilename, onProgress));
                    }
                }
                if (response.statusCode !== 200) {
                    fileStream.close();
                    fs.unlink(destination, () => { });
                    return reject(new Error(`Download failed with status HTTP ${response.statusCode}`));
                }
                const totalBytes = parseInt(response.headers['content-length'] || '0', 10);
                let downloadedBytes = 0;
                response.on('data', (chunk) => {
                    downloadedBytes += chunk.length;
                    fileStream.write(chunk);
                    if (totalBytes > 0) {
                        const pct = Math.min(95, Math.round((downloadedBytes / totalBytes) * 90) + 5);
                        onProgress?.(pct, `Downloaded ${Math.round(downloadedBytes / 1024 / 1024)}MB of ${Math.round(totalBytes / 1024 / 1024)}MB`);
                    }
                    else {
                        onProgress?.(50, `Downloaded ${Math.round(downloadedBytes / 1024 / 1024)}MB`);
                    }
                });
                response.on('end', () => {
                    fileStream.end(() => {
                        onProgress?.(98, `Download complete: ${targetFilename}`);
                        resolve(destination);
                    });
                });
                response.on('error', (err) => {
                    fileStream.close();
                    fs.unlink(destination, () => { });
                    reject(err);
                });
            });
            request.on('error', (err) => {
                fileStream.close();
                fs.unlink(destination, () => { });
                reject(err);
            });
        });
    }
}
exports.ToolchainDownloader = ToolchainDownloader;
//# sourceMappingURL=ToolchainDownloader.js.map