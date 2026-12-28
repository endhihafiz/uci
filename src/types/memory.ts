export type MemoryMediaItem = {
  url: string;
  display_url?: string | null;
};

export type Memory = {
  id: string;
  title: string;
  description: string;
  image_url: string;
  // Varian WebP ringan untuk tampilan (poster untuk video); kosong untuk kenangan lama.
  display_url?: string | null;
  // Carousel: daftar foto satu postingan (foto pertama = image_url).
  // Kosong/null untuk postingan lama satu foto dan video.
  media_items?: MemoryMediaItem[] | null;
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
