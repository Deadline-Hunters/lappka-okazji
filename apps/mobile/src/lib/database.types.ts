// WARN: DO NOT EDIT, FILE GENERATED WITH `npm run db:types`

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      bookmarked_deals: {
        Row: {
          created_at: string;
          deal_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          deal_id: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          deal_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bookmarked_deals_deal_id_fkey";
            columns: ["deal_id"];
            isOneToOne: false;
            referencedRelation: "deals";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookmarked_deals_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      brands: {
        Row: {
          created_at: string;
          id: string;
          logo_background: string | null;
          logo_url: string;
          name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          logo_background?: string | null;
          logo_url: string;
          name: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          logo_background?: string | null;
          logo_url?: string;
          name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      categories: {
        Row: {
          created_at: string;
          emoji: string;
          id: string;
          label: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          emoji: string;
          id: string;
          label: string;
        };
        Update: {
          created_at?: string;
          emoji?: string;
          id?: string;
          label?: string;
        };
        Relationships: [];
      };
      coupon_claims: {
        Row: {
          claimed_at: string;
          coupon_id: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          claimed_at?: string;
          coupon_id: string;
          user_id: string;
        };
        Update: {
          claimed_at?: string;
          coupon_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "coupon_claims_coupon_id_fkey";
            columns: ["coupon_id"];
            isOneToOne: false;
            referencedRelation: "coupons";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "coupon_claims_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      coupons: {
        Row: {
          brand_id: string;
          category_id: string;
          claimed_count: number;
          code: string | null;
          created_at: string;
          description: string | null;
          discount_label: string | null;
          id: string;
          old_price: number | null;
          price: number | null;
          qr_code: string | null;
          title: string;
          total_quantity: number;
          updated_at: string;
          valid_until: string | null;
        };
        ComputedFields: never;
        Insert: {
          brand_id: string;
          category_id: string;
          claimed_count?: number;
          code?: string | null;
          created_at?: string;
          description?: string | null;
          discount_label?: string | null;
          id?: string;
          old_price?: number | null;
          price?: number | null;
          qr_code?: string | null;
          title: string;
          total_quantity?: number;
          updated_at?: string;
          valid_until?: string | null;
        };
        Update: {
          brand_id?: string;
          category_id?: string;
          claimed_count?: number;
          code?: string | null;
          created_at?: string;
          description?: string | null;
          discount_label?: string | null;
          id?: string;
          old_price?: number | null;
          price?: number | null;
          qr_code?: string | null;
          title?: string;
          total_quantity?: number;
          updated_at?: string;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "coupons_brand_id_fkey";
            columns: ["brand_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "coupons_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
        ];
      };
      deal_notifications: {
        Row: {
          category_id: string;
          created_at: string;
          deal_id: string;
          deal_title: string;
          deliver_at: string;
          delivered_at: string | null;
          id: string;
          is_early_access: boolean;
          location_name: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          category_id: string;
          created_at?: string;
          deal_id: string;
          deal_title: string;
          deliver_at: string;
          delivered_at?: string | null;
          id?: string;
          is_early_access?: boolean;
          location_name: string;
          user_id: string;
        };
        Update: {
          category_id?: string;
          created_at?: string;
          deal_id?: string;
          deal_title?: string;
          deliver_at?: string;
          delivered_at?: string | null;
          id?: string;
          is_early_access?: boolean;
          location_name?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "deal_notifications_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deal_notifications_deal_id_fkey";
            columns: ["deal_id"];
            isOneToOne: false;
            referencedRelation: "deals";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deal_notifications_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      deal_reports: {
        Row: {
          created_at: string;
          deal_id: string;
          reason: string | null;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          deal_id: string;
          reason?: string | null;
          user_id: string;
        };
        Update: {
          created_at?: string;
          deal_id?: string;
          reason?: string | null;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "deal_reports_deal_id_fkey";
            columns: ["deal_id"];
            isOneToOne: false;
            referencedRelation: "deals";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deal_reports_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      deal_votes: {
        Row: {
          created_at: string;
          deal_id: string;
          id: string;
          user_id: string;
          vote: Database["public"]["Enums"]["deal_vote"];
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          deal_id: string;
          id?: string;
          user_id: string;
          vote: Database["public"]["Enums"]["deal_vote"];
        };
        Update: {
          created_at?: string;
          deal_id?: string;
          id?: string;
          user_id?: string;
          vote?: Database["public"]["Enums"]["deal_vote"];
        };
        Relationships: [
          {
            foreignKeyName: "deal_votes_deal_id_fkey";
            columns: ["deal_id"];
            isOneToOne: false;
            referencedRelation: "deals";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deal_votes_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      deals: {
        Row: {
          brand_id: string | null;
          category_id: string;
          confirmations: number;
          coupon_code: string | null;
          created_at: string;
          created_by: string | null;
          denials: number;
          description: string | null;
          discount_label: string | null;
          id: string;
          image_url: string | null;
          location_id: string;
          moderated_at: string | null;
          moderated_by: string | null;
          moderation_status: Database["public"]["Enums"]["moderation_status"];
          old_price: number | null;
          price: number | null;
          rejection_reason: string | null;
          title: string;
          updated_at: string;
          valid_until: string | null;
          author_is_verified: boolean | null;
          author_username: string | null;
        };
        ComputedFields: "author_is_verified" | "author_username";
        Insert: {
          brand_id?: string | null;
          category_id: string;
          confirmations?: number;
          coupon_code?: string | null;
          created_at?: string;
          created_by?: string | null;
          denials?: number;
          description?: string | null;
          discount_label?: string | null;
          id?: string;
          image_url?: string | null;
          location_id: string;
          moderated_at?: string | null;
          moderated_by?: string | null;
          moderation_status?: Database["public"]["Enums"]["moderation_status"];
          old_price?: number | null;
          price?: number | null;
          rejection_reason?: string | null;
          title: string;
          updated_at?: string;
          valid_until?: string | null;
        };
        Update: {
          brand_id?: string | null;
          category_id?: string;
          confirmations?: number;
          coupon_code?: string | null;
          created_at?: string;
          created_by?: string | null;
          denials?: number;
          description?: string | null;
          discount_label?: string | null;
          id?: string;
          image_url?: string | null;
          location_id?: string;
          moderated_at?: string | null;
          moderated_by?: string | null;
          moderation_status?: Database["public"]["Enums"]["moderation_status"];
          old_price?: number | null;
          price?: number | null;
          rejection_reason?: string | null;
          title?: string;
          updated_at?: string;
          valid_until?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "deals_brand_id_fkey";
            columns: ["brand_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deals_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deals_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deals_location_id_fkey";
            columns: ["location_id"];
            isOneToOne: false;
            referencedRelation: "locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deals_moderated_by_fkey";
            columns: ["moderated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      locations: {
        Row: {
          address: string | null;
          brand_id: string | null;
          created_at: string;
          id: string;
          location: unknown;
          name: string;
          osm_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          brand_id?: string | null;
          created_at?: string;
          id?: string;
          location: unknown;
          name: string;
          osm_id?: string | null;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          brand_id?: string | null;
          created_at?: string;
          id?: string;
          location?: unknown;
          name?: string;
          osm_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "locations_brand_id_fkey";
            columns: ["brand_id"];
            isOneToOne: false;
            referencedRelation: "brands";
            referencedColumns: ["id"];
          },
        ];
      };
      personal_data_reveal_attempts: {
        Row: {
          attempted_at: string;
          id: number;
          succeeded: boolean;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          attempted_at?: string;
          id?: never;
          succeeded: boolean;
          user_id: string;
        };
        Update: {
          attempted_at?: string;
          id?: never;
          succeeded?: boolean;
          user_id?: string;
        };
        Relationships: [];
      };
      polish_stopwords: {
        Row: {
          word: string;
        };
        ComputedFields: never;
        Insert: {
          word: string;
        };
        Update: {
          word?: string;
        };
        Relationships: [];
      };
      profanity_words: {
        Row: {
          word: string;
        };
        ComputedFields: never;
        Insert: {
          word: string;
        };
        Update: {
          word?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          age: number | null;
          ban_reason: string | null;
          banned_at: string | null;
          created_at: string;
          first_name: string | null;
          id: string;
          is_admin: boolean;
          is_banned: boolean;
          is_verified: boolean;
          lappsy_balance: number;
          last_name: string | null;
          marketing_email_consent: boolean;
          marketing_email_consent_at: string | null;
          net_votes: number;
          terms_accepted: boolean;
          terms_accepted_at: string | null;
          updated_at: string;
          username: string | null;
          verified_override: boolean | null;
        };
        ComputedFields: never;
        Insert: {
          age?: number | null;
          ban_reason?: string | null;
          banned_at?: string | null;
          created_at?: string;
          first_name?: string | null;
          id: string;
          is_admin?: boolean;
          is_banned?: boolean;
          is_verified?: boolean;
          lappsy_balance?: number;
          last_name?: string | null;
          marketing_email_consent?: boolean;
          marketing_email_consent_at?: string | null;
          net_votes?: number;
          terms_accepted?: boolean;
          terms_accepted_at?: string | null;
          updated_at?: string;
          username?: string | null;
          verified_override?: boolean | null;
        };
        Update: {
          age?: number | null;
          ban_reason?: string | null;
          banned_at?: string | null;
          created_at?: string;
          first_name?: string | null;
          id?: string;
          is_admin?: boolean;
          is_banned?: boolean;
          is_verified?: boolean;
          lappsy_balance?: number;
          last_name?: string | null;
          marketing_email_consent?: boolean;
          marketing_email_consent_at?: string | null;
          net_votes?: number;
          terms_accepted?: boolean;
          terms_accepted_at?: string | null;
          updated_at?: string;
          username?: string | null;
          verified_override?: boolean | null;
        };
        Relationships: [];
      };
      user_preferences: {
        Row: {
          favorite_categories: string[];
          notifications_enabled: boolean;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          favorite_categories?: string[];
          notifications_enabled?: boolean;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          favorite_categories?: string[];
          notifications_enabled?: boolean;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_preferences_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      user_push_tokens: {
        Row: {
          created_at: string;
          id: string;
          platform: string;
          token: string;
          updated_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          platform: string;
          token: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          platform?: string;
          token?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_push_tokens_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      acknowledge_deal_notifications: {
        Args: { p_notification_ids: string[] };
        Returns: number;
      };
      admin_list_coupons: {
        Args: Record<PropertyKey, never>;
        Returns: {
          brand_id: string;
          brand_logo_background: string;
          brand_logo_url: string;
          brand_name: string;
          category_emoji: string;
          category_id: string;
          category_label: string;
          claimed_count: number;
          code: string;
          created_at: string;
          description: string;
          discount_label: string;
          id: string;
          old_price: number;
          price: number;
          qr_code: string;
          title: string;
          total_quantity: number;
          valid_until: string;
        }[];
      };
      admin_list_moderation_deals: {
        Args: { p_filter?: string; p_limit?: number; p_offset?: number };
        Returns: {
          author_id: string;
          author_is_banned: boolean;
          author_username: string;
          category_emoji: string;
          category_id: string;
          category_label: string;
          confirmations: number;
          coupon_code: string;
          created_at: string;
          denials: number;
          description: string;
          discount_label: string;
          id: string;
          image_url: string;
          location_address: string;
          location_name: string;
          moderated_at: string;
          moderation_status: Database["public"]["Enums"]["moderation_status"];
          old_price: number;
          price: number;
          rejection_reason: string;
          report_reasons: string[];
          reports_count: number;
          title: string;
          valid_until: string;
        }[];
      };
      admin_list_users: {
        Args: {
          p_filter?: string;
          p_limit?: number;
          p_offset?: number;
          p_query?: string;
        };
        Returns: {
          ban_reason: string;
          banned_at: string;
          created_at: string;
          deals_count: number;
          id: string;
          is_admin: boolean;
          is_banned: boolean;
          is_verified: boolean;
          lappsy_balance: number;
          net_votes: number;
          username: string;
        }[];
      };
      admin_moderate_deal: {
        Args: { p_deal_id: string; p_decision: string; p_reason?: string };
        Returns: Database["public"]["Enums"]["moderation_status"];
      };
      admin_set_user_ban: {
        Args: { p_is_banned: boolean; p_reason?: string; p_user_id: string };
        Returns: undefined;
      };
      admin_set_user_verified: {
        Args: { p_is_verified: boolean; p_user_id: string };
        Returns: undefined;
      };
      are_similar_deal_titles: {
        Args: { p_title_a: string; p_title_b: string };
        Returns: boolean;
      };
      author_is_verified: {
        Args: {
          p_deal: Omit<
            Database["public"]["Tables"]["deals"]["Row"],
            Database["public"]["Tables"]["deals"]["ComputedFields"]
          >;
        };
        Returns: boolean;
      };
      author_username: {
        Args: {
          p_deal: Omit<
            Database["public"]["Tables"]["deals"]["Row"],
            Database["public"]["Tables"]["deals"]["ComputedFields"]
          >;
        };
        Returns: string;
      };
      claim_coupon: {
        Args: { p_coupon_id: string };
        Returns: {
          claimed_count: number;
          code: string;
          coupon_id: string;
          qr_code: string;
          total_quantity: number;
        }[];
      };
      claim_due_push_notifications: {
        Args: { p_limit?: number };
        Returns: {
          category_id: string;
          deal_id: string;
          deal_title: string;
          is_early_access: boolean;
          location_name: string;
          notification_id: string;
          platform: string;
          push_token: string;
          user_id: string;
        }[];
      };
      contains_profanity: { Args: { p_text: string }; Returns: boolean };
      coupon_reserved_quantity: { Args: { p_total: number }; Returns: number };
      deal_product_tokens_match: {
        Args: { p_a: string; p_b: string };
        Returns: boolean;
      };
      deals_in_bounds: {
        Args: {
          p_center_lat?: number;
          p_center_lng?: number;
          p_limit?: number;
          p_max_lat: number;
          p_max_lng: number;
          p_min_lat: number;
          p_min_lng: number;
        };
        Returns: {
          address: string;
          author_is_verified: boolean;
          author_username: string;
          category_id: string;
          category_label: string;
          confirmations: number;
          coupon_code: string;
          created_at: string;
          deal_brand_id: string;
          deal_brand_name: string;
          denials: number;
          description: string;
          discount_label: string;
          distance_m: number;
          emoji: string;
          id: string;
          image_url: string;
          is_mine: boolean;
          latitude: number;
          location_id: string;
          location_name: string;
          longitude: number;
          old_price: number;
          price: number;
          title: string;
          valid_until: string;
        }[];
      };
      deals_near: {
        Args: {
          p_include_expired?: boolean;
          p_latitude: number;
          p_limit?: number;
          p_longitude: number;
          p_radius_m?: number;
        };
        Returns: {
          address: string;
          author_is_verified: boolean;
          author_username: string;
          category_id: string;
          category_label: string;
          confirmations: number;
          coupon_code: string;
          created_at: string;
          deal_brand_id: string;
          deal_brand_name: string;
          denials: number;
          description: string;
          discount_label: string;
          distance_m: number;
          emoji: string;
          id: string;
          image_url: string;
          is_mine: boolean;
          latitude: number;
          location_id: string;
          location_name: string;
          longitude: number;
          old_price: number;
          price: number;
          title: string;
          valid_until: string;
        }[];
      };
      find_duplicate_deal: {
        Args: {
          p_apply_to_all_stores?: boolean;
          p_location_id?: string;
          p_location_latitude?: number;
          p_location_longitude?: number;
          p_location_name?: string;
          p_title: string;
        };
        Returns: {
          distance_m: number;
          id: string;
          location_name: string;
          title: string;
        }[];
      };
      get_my_personal_data_masked: {
        Args: Record<PropertyKey, never>;
        Returns: {
          email: string;
          first_name: string;
          last_name: string;
        }[];
      };
      get_my_profile_stats: {
        Args: Record<PropertyKey, never>;
        Returns: {
          confirmations_count: number;
          lappsy_balance: number;
          submissions_count: number;
        }[];
      };
      list_available_coupons: {
        Args: Record<PropertyKey, never>;
        Returns: {
          brand_logo_background: string;
          brand_logo_url: string;
          brand_name: string;
          category_emoji: string;
          category_label: string;
          claimed_count: number;
          code: string;
          description: string;
          discount_label: string;
          has_code: boolean;
          has_qr_code: boolean;
          id: string;
          is_claimed_by_me: boolean;
          old_price: number;
          price: number;
          qr_code: string;
          reserved_quantity: number;
          title: string;
          total_quantity: number;
          valid_until: string;
        }[];
      };
      list_due_deal_notifications: {
        Args: { p_limit?: number };
        Returns: {
          category_id: string;
          deal_id: string;
          deal_title: string;
          deliver_at: string;
          id: string;
          is_early_access: boolean;
          location_name: string;
        }[];
      };
      locations_near: {
        Args: {
          p_latitude: number;
          p_limit?: number;
          p_longitude: number;
          p_radius_m?: number;
        };
        Returns: {
          address: string;
          brand_id: string;
          brand_name: string;
          distance_m: number;
          id: string;
          latitude: number;
          longitude: number;
          name: string;
        }[];
      };
      normalize_deal_product_tokens: {
        Args: { p_title: string };
        Returns: string[];
      };
      register_push_token: {
        Args: { p_platform: string; p_token: string };
        Returns: undefined;
      };
      report_deal: {
        Args: { p_deal_id: string; p_reason?: string };
        Returns: Database["public"]["Enums"]["moderation_status"];
      };
      reveal_my_personal_data: {
        Args: { p_password: string };
        Returns: {
          email: string;
          first_name: string;
          last_name: string;
          status: string;
        }[];
      };
      submit_deal: {
        Args: {
          p_apply_to_all_stores?: boolean;
          p_category_id: string;
          p_coupon_code?: string;
          p_description?: string;
          p_discount_label?: string;
          p_image_url?: string;
          p_location_address?: string;
          p_location_id?: string;
          p_location_latitude?: number;
          p_location_longitude?: number;
          p_location_name?: string;
          p_old_price?: number;
          p_price?: number;
          p_title: string;
          p_valid_until?: string;
        };
        Returns: string;
      };
      unregister_push_token: { Args: { p_token: string }; Returns: undefined };
      upsert_my_preferences: {
        Args: {
          p_favorite_categories: string[];
          p_notifications_enabled?: boolean;
        };
        Returns: {
          favorite_categories: string[];
          notifications_enabled: boolean;
          updated_at: string;
        }[];
      };
      verification_net_votes_threshold: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
    };
    Enums: {
      deal_vote: "confirm" | "deny";
      moderation_status:
        | "pending"
        | "approved"
        | "rejected"
        | "in_moderation"
        | "needs_approval";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      deal_vote: ["confirm", "deny"],
      moderation_status: [
        "pending",
        "approved",
        "rejected",
        "in_moderation",
        "needs_approval",
      ],
    },
  },
} as const;
