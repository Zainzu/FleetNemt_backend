import { Injectable, NotFoundException, StreamableFile } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { AppConfiguration } from '../config/configuration.interface';

export type PhotoFolder = 'profiles' | 'inspections';

/**
 * Uploaded JPEGs, on disk in UPLOAD_DIR. Nothing else touches the files, so moving to S3 later
 * only changes this class. Ids are UUIDs checked by the callers, never text from a client.
 */
@Injectable()
export class StorageService {
  private readonly root: string;

  constructor(config: ConfigService<AppConfiguration, true>) {
    this.root = resolve(config.get('storage.uploadDir', { infer: true }));
  }

  async save(folder: PhotoFolder, id: string, photo: Buffer): Promise<void> {
    const path = this.pathOf(folder, id);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, photo);
  }

  async read(folder: PhotoFolder, id: string): Promise<StreamableFile> {
    try {
      const photo = await readFile(this.pathOf(folder, id));
      return new StreamableFile(photo, { type: 'image/jpeg' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new NotFoundException('Photo not found');
      }
      throw error;
    }
  }

  async remove(folder: PhotoFolder, id: string): Promise<void> {
    await rm(this.pathOf(folder, id), { force: true });
  }

  private pathOf(folder: PhotoFolder, id: string): string {
    return join(this.root, folder, `${id}.jpg`);
  }
}
