ALTER TABLE gallery_images
  DROP CONSTRAINT gallery_images_category_check,
  ALTER COLUMN category TYPE VARCHAR(100);
