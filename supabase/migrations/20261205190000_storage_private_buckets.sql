-- Batch P0-1: Ensure sensitive attachment storage buckets are private (non-public)
-- and restrict amc-attachments storage SELECT policy to authenticated users.

UPDATE storage.buckets
SET public = false
WHERE id IN (
  'amc-attachments',
  'task_attachments',
  'ticket_attachments',
  'vehicle-documents'
);

DROP POLICY IF EXISTS "Public View AMC Attachments" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated View AMC Attachments" ON storage.objects;
CREATE POLICY "Authenticated View AMC Attachments" ON storage.objects
  FOR SELECT
  TO authenticated
  USING (bucket_id = 'amc-attachments');
