/**
 * worker_cli.ts — TypeScript CLI wrapper for AnyMD Windows Heavy-Compute Worker
 * Invokes build_zettel_vault.py via child_process and reports progress to AnyMD dashboard.
 */

import { spawn } from 'child_process';
import path from 'path';

export interface WorkerBuildStats {
  totalScanned: number;
  uniqueMd5: number;
  elapsedSeconds: number;
  outputZip: string;
}

export class AnyMDWorkerClient {
  private scriptPath: string;

  constructor(scriptPath?: string) {
    this.scriptPath = scriptPath || path.join(__dirname, 'build_zettel_vault.py');
  }

  public runBuild(
    roots: string[] = ['M:\\meow-vault'],
    outputZip?: string,
    onProgress?: (logLine: string) => void
  ): Promise<WorkerBuildStats> {
    return new Promise((resolve, reject) => {
      const args = [this.scriptPath, ...roots];
      if (outputZip) {
        args.push('--output', outputZip);
      }

      const proc = spawn('python', args, {
        shell: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });

      let stdoutAccum = '';
      let stderrAccum = '';

      proc.stdout.on('data', (chunk) => {
        const text = chunk.toString('utf-8');
        stdoutAccum += text;
        if (onProgress) onProgress(text);
      });

      proc.stderr.on('data', (chunk) => {
        const text = chunk.toString('utf-8');
        stderrAccum += text;
        if (onProgress) onProgress(text);
      });

      proc.on('close', (code) => {
        if (code !== 0) {
          return reject(new Error(`Worker process exited with code ${code}: ${stderrAccum}`));
        }

        try {
          const jsonMatch = stdoutAccum.match(/\{[\s\S]*"output_zip"[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            resolve({
              totalScanned: parsed.total_scanned,
              uniqueMd5: parsed.unique_md5,
              elapsedSeconds: parsed.elapsed_seconds,
              outputZip: parsed.output_zip
            });
          } else {
            resolve({
              totalScanned: 0,
              uniqueMd5: 0,
              elapsedSeconds: 0,
              outputZip: outputZip || ''
            });
          }
        } catch (e) {
          reject(new Error(`Failed to parse worker output: ${e}`));
        }
      });
    });
  }
}
