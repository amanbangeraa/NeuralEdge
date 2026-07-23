/**
 * ToolchainDownloader Utility
 * Subsystem: NeuralEdge Studio Toolchain Manager
 */

import * as http from 'http';
import * as https from 'https';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export class ToolchainDownloader {
  public static async downloadFile(
    url: string,
    targetFilename: string,
    onProgress?: (progress: number, stage: string) => void
  ): Promise<string> {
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
          fs.unlink(destination, () => {});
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
          } else {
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
          fs.unlink(destination, () => {});
          reject(err);
        });
      });

      request.on('error', (err) => {
        fileStream.close();
        fs.unlink(destination, () => {});
        reject(err);
      });
    });
  }
}
