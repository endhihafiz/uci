export type Memory = {
  id: string;
  title: string;
  description: string;
  image_url: string;
  // Varian WebP ringan untuk tampilan (poster untuk video); kosong untuk kenangan lama.
  display_url?: string | null;
  media_type: "image" | "video";
  category: string;
  uploader?: string | null;
  memory_date: string;
  is_favorite: boolean;
  created_at: string;
};

export type MemoryComment = {
  id: string;
  memory_id: string;
  parent_comment_id: string | null;
  author_name: string;
  content: string;
  created_at: string;
};
