import { setStorageProvider, resetStorageProvider } from '../../src/services/storage.service.js';

/**
 * Install an in-memory storage provider (no network). Returns its recorded state.
 * @param {object} [opts]
 * @param {number} [opts.failUploadOn] make the Nth upload call fail (1-based)
 * @param {boolean} [opts.failDelete]  make every delete fail
 * @param {number} [opts.uploadDelayMs] wait before finishing each upload (helps race tests)
 */
export const useFakeStorage = ({ failUploadOn, failDelete = false, uploadDelayMs = 0 } = {}) => {
  const state = { uploadCalls: 0, uploads: [], deleted: [] };

  setStorageProvider({
    upload: async (buffer, { folder }) => {
      state.uploadCalls += 1;
      const n = state.uploadCalls;
      if (uploadDelayMs) await new Promise((r) => setTimeout(r, uploadDelayMs));
      if (failUploadOn === n) throw new Error('fake storage: upload failed');
      const publicId = `${folder}/fake-${n}`;
      state.uploads.push({ publicId, folder, size: buffer.length });
      return { url: `https://fake.storage.test/${publicId}.jpg`, publicId };
    },
    destroy: async (publicId) => {
      if (failDelete) throw new Error('fake storage: delete failed');
      state.deleted.push(publicId);
    },
  });

  return state;
};

/** Restore the real provider (call in after/afterEach). */
export const restoreStorage = resetStorageProvider;
