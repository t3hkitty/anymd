import JSZip from 'jszip';

export interface ZipVirtualInspectionResult {
  zipHeaderValid: boolean;
  zipVirtualFolder: boolean;
  zipMalformedWarning?: string;
  entries: string[];
}

export function validateZipHeader(bytes: Uint8Array): { valid: boolean; reason?: string } {
  if (!bytes || bytes.length < 4) {
    return { valid: false, reason: 'Malformed or corrupt ZIP header' };
  }
  const isLocalHeader =
    bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  const isEmptyArchive =
    bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x05 && bytes[3] === 0x06;

  if (!isLocalHeader && !isEmptyArchive) {
    return { valid: false, reason: 'Malformed or corrupt ZIP header' };
  }
  return { valid: true };
}

/**
 * Validates a `.zip` archive's header and central directory before offering
 * virtual-folder browsing (never extracting full contents to disk by default).
 */
export async function inspectZipVirtualEntries(
  bytes: Uint8Array
): Promise<ZipVirtualInspectionResult> {
  const header = validateZipHeader(bytes);
  if (!header.valid) {
    return {
      zipHeaderValid: false,
      zipVirtualFolder: false,
      zipMalformedWarning: 'Malformed or corrupt ZIP header — virtual folder browsing disabled',
      entries: [],
    };
  }

  try {
    const zip = await JSZip.loadAsync(bytes);
    const entries = Object.keys(zip.files).sort();
    return {
      zipHeaderValid: true,
      zipVirtualFolder: true,
      entries,
    };
  } catch {
    return {
      zipHeaderValid: false,
      zipVirtualFolder: false,
      zipMalformedWarning: 'Corrupt ZIP central directory — virtual folder browsing disabled',
      entries: [],
    };
  }
}
