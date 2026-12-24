-- Allow all safe document and file formats in attachment buckets
-- Application-level security (lib/security/file-guard.ts) blocks dangerous executables/scripts.
UPDATE storage.buckets
SET allowed_mime_types = NULL,
    file_size_limit = COALESCE(file_size_limit, 104857600)
WHERE id IN (
  'requirement-files',
  'ticket-attachments',
  'chat-attachments',
  'resolution-files',
  'dms-documents',
  'vehicle-documents'
);
