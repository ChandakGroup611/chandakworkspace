-- Scalable dynamic master linking for Liaison activity categories.
-- Zero new columns needed when future masters (consultants, vendors, etc.) are added.

ALTER TABLE public.liaison_activity_categories
  ADD COLUMN IF NOT EXISTS linked_masters TEXT[] NOT NULL DEFAULT '{}';

-- Seed sensible defaults for existing built-in categories only when still empty.
UPDATE public.liaison_activity_categories
  SET linked_masters = ARRAY['authority_contacts'], updated_at = now()
  WHERE lower(trim(name)) = 'authority visit' AND COALESCE(array_length(linked_masters, 1), 0) = 0;

UPDATE public.liaison_activity_categories
  SET linked_masters = ARRAY['departments'], updated_at = now()
  WHERE lower(trim(name)) = 'internal meeting' AND COALESCE(array_length(linked_masters, 1), 0) = 0;
