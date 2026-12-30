export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export interface Database {
  public: {
    Tables: {
      user_storage: {
        Row: {
          user_id: string;
          key: string;
          value: Json | null;
          updated_at: string;
          /** Migration 010 : tombstone (suppression synchronisée). */
          deleted: boolean;
          deleted_at: string | null;
        };
        Insert: {
          user_id: string;
          key: string;
          value?: Json | null;
          updated_at?: string;
          deleted?: boolean;
        };
        Update: {
          value?: Json | null;
          updated_at?: string;
          deleted?: boolean;
        };
        Relationships: [];
      };
      entitlements: {
        Row: {
          user_id: string;
          tier: 'free' | 'pro';
          pro_until: string | null;
          trial_ends_at: string | null;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          tier?: 'free' | 'pro';
          pro_until?: string | null;
          trial_ends_at?: string | null;
        };
        Update: {
          tier?: 'free' | 'pro';
          pro_until?: string | null;
          trial_ends_at?: string | null;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          email: string | null;
          full_name: string | null;
          avatar_url: string | null;
          created_at: string;
        };
        Insert: {
          id: string;
          email?: string | null;
          full_name?: string | null;
          avatar_url?: string | null;
        };
        Update: {
          email?: string | null;
          full_name?: string | null;
          avatar_url?: string | null;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      upsert_daily_log: {
        Args: {
          p_date:        string;
          p_xp_earned:   number;
          p_tasks_done:  number;
          p_streak_day:  number;
          p_metadata?:   Json | null;
        };
        Returns: void;
      };
      sync_pull: {
        Args: { p_since: string; p_after_key: string; p_limit: number };
        Returns: { key: string; value: Json; updated_at: string }[];
      };
      /** Migration 010 : écriture conditionnelle par lots. */
      sync_push: {
        Args: { p_items: Json };
        Returns: Json;
      };
      /** Migration 010 : pull paginé avec tombstones et resync. */
      sync_pull_v2: {
        Args: { p_since: string | null; p_after_key: string; p_limit: number };
        Returns: Json;
      };
      sync_delete_all: {
        Args: Record<string, never>;
        Returns: Json;
      };
      sync_usage: {
        Args: Record<string, never>;
        Returns: Json;
      };
      keep_alive: {
        Args: Record<string, never>;
        Returns: string;
      };
      get_changes_since: {
        Args: { p_since: string };
        Returns: { key: string; value: Json; updated_at: string }[];
      };
      // ─── Migration 012 : amis (docs/architecture/friends.md § 4) ─────────
      ensure_social_profile: {
        Args: { p_handle: string; p_avatar_emoji?: string | null; p_avatar_color?: string | null };
        Returns: Json;
      };
      set_social_visibility: {
        Args: { p_visibility: string };
        Returns: Json;
      };
      regenerate_invite_code: {
        Args: Record<string, never>;
        Returns: Json;
      };
      delete_social_profile: {
        Args: Record<string, never>;
        Returns: Json;
      };
      send_friend_request: {
        Args: { p_code: string };
        Returns: Json;
      };
      respond_friend_request: {
        Args: { p_from: string; p_accept: boolean };
        Returns: Json;
      };
      remove_friend: {
        Args: { p_other: string };
        Returns: Json;
      };
      publish_shared_stats: {
        Args: { p_payload: Json };
        Returns: Json;
      };
      publish_shared_session: {
        Args: { p_session_id: string; p_payload: Json };
        Returns: Json;
      };
      unpublish_shared_session: {
        Args: { p_session_id: string };
        Returns: Json;
      };
      list_friends: {
        Args: Record<string, never>;
        Returns: Json;
      };
      friend_profile: {
        Args: { p_user: string };
        Returns: Json;
      };
      friends_feed: {
        Args: { p_before?: string | null; p_before_id?: string | null; p_limit?: number };
        Returns: Json;
      };
      react: {
        Args: { p_session: string; p_on: boolean };
        Returns: Json;
      };
      /** Migration 013 : réactions rapides 💪 🔥 👏 (p_emoji null = retirer). */
      react_with: {
        Args: { p_session: string; p_emoji: string | null };
        Returns: Json;
      };
      /** Migration 014 : ma photo de profil, montrée aux amis (p_photo null = retirer). */
      set_social_photo: {
        Args: { p_photo: string | null; p_at: string | null };
        Returns: Json;
      };
      friend_photos: {
        Args: { p_users: string[] };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}
