export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      affirmation_transcripts: {
        Row: {
          category: string | null
          created_at: string
          id: string
          session_id: string
          source: string
          transcript_text: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          id?: string
          session_id: string
          source?: string
          transcript_text: string
        }
        Update: {
          category?: string | null
          created_at?: string
          id?: string
          session_id?: string
          source?: string
          transcript_text?: string
        }
        Relationships: []
      }
      ai_usage: {
        Row: {
          count: number
          day: string
          fn: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          day: string
          fn: string
          user_id: string
        }
        Update: {
          count?: number
          day?: string
          fn?: string
          user_id?: string
        }
        Relationships: []
      }
      app_config: {
        Row: {
          ai_cap_build_track: number
          ai_cap_personalize: number
          ai_cap_transcribe: number
          enforce_tiers: boolean
          free_recording_limit: number
          id: boolean
          legacy_promo_cutoff: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_cap_build_track?: number
          ai_cap_personalize?: number
          ai_cap_transcribe?: number
          enforce_tiers?: boolean
          free_recording_limit?: number
          id?: boolean
          legacy_promo_cutoff?: string | null
          updated_at?: string
        }
        Update: {
          ai_cap_build_track?: number
          ai_cap_personalize?: number
          ai_cap_transcribe?: number
          enforce_tiers?: boolean
          free_recording_limit?: number
          id?: boolean
          legacy_promo_cutoff?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      events: {
        Row: {
          created_at: string
          event: string
          id: string
          metadata: Json | null
          page: string | null
          session_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event: string
          id?: string
          metadata?: Json | null
          page?: string | null
          session_id: string
        }
        Update: {
          created_at?: string
          event?: string
          id?: string
          metadata?: Json | null
          page?: string | null
          session_id?: string
        }
        Relationships: []
      }
      feedback: {
        Row: {
          category: string
          created_at: string
          email: string | null
          id: string
          message: string
          name: string | null
          page: string | null
          session_id: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          email?: string | null
          id?: string
          message: string
          name?: string | null
          page?: string | null
          session_id?: string | null
          user_agent?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          email?: string | null
          id?: string
          message?: string
          name?: string | null
          page?: string | null
          session_id?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      identity_intakes: {
        Row: {
          blockers: string | null
          created_at: string
          id: string
          identity_gaps: string | null
          intake_mode: string
          negative_patterns: string | null
          outcomes: string | null
          peak_identity: string | null
          session_id: string
          simple_goals: string | null
        }
        ComputedFields: never
        Insert: {
          blockers?: string | null
          created_at?: string
          id?: string
          identity_gaps?: string | null
          intake_mode?: string
          negative_patterns?: string | null
          outcomes?: string | null
          peak_identity?: string | null
          session_id: string
          simple_goals?: string | null
        }
        Update: {
          blockers?: string | null
          created_at?: string
          id?: string
          identity_gaps?: string | null
          intake_mode?: string
          negative_patterns?: string | null
          outcomes?: string | null
          peak_identity?: string | null
          session_id?: string
          simple_goals?: string | null
        }
        Relationships: []
      }
      leads: {
        Row: {
          created_at: string
          email: string
          id: string
          is_founding_member: boolean
          last_name: string | null
          name: string
          promo_tier: string | null
          ref_code: string | null
          referral_code: string | null
          utm_campaign: string | null
          utm_content: string | null
          utm_medium: string | null
          utm_source: string | null
          utm_term: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          is_founding_member?: boolean
          last_name?: string | null
          name: string
          promo_tier?: string | null
          ref_code?: string | null
          referral_code?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          is_founding_member?: boolean
          last_name?: string | null
          name?: string
          promo_tier?: string | null
          ref_code?: string | null
          referral_code?: string | null
          utm_campaign?: string | null
          utm_content?: string | null
          utm_medium?: string | null
          utm_source?: string | null
          utm_term?: string | null
        }
        Relationships: []
      }
      page_views: {
        Row: {
          created_at: string
          id: string
          page: string
          referrer: string | null
          session_id: string
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          page?: string
          referrer?: string | null
          session_id: string
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          page?: string
          referrer?: string | null
          session_id?: string
          user_agent?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      promo_attempts: {
        Row: {
          attempted_at: string
          id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempted_at?: string
          id?: number
          user_id: string
        }
        Update: {
          attempted_at?: string
          id?: number
          user_id?: string
        }
        Relationships: []
      }
      promo_codes: {
        Row: {
          active: boolean
          code: string
          created_at: string
          duration_days: number | null
          grants_tier: Database["public"]["Enums"]["user_tier"]
          is_founding_member: boolean
          legacy_key: string | null
          max_redemptions: number | null
          redemption_count: number
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          duration_days?: number | null
          grants_tier: Database["public"]["Enums"]["user_tier"]
          is_founding_member?: boolean
          legacy_key?: string | null
          max_redemptions?: number | null
          redemption_count?: number
          valid_until?: string | null
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          duration_days?: number | null
          grants_tier?: Database["public"]["Enums"]["user_tier"]
          is_founding_member?: boolean
          legacy_key?: string | null
          max_redemptions?: number | null
          redemption_count?: number
          valid_until?: string | null
        }
        Relationships: []
      }
      promo_redemptions: {
        Row: {
          code: string
          id: string
          redeemed_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          id?: string
          redeemed_at?: string
          user_id: string
        }
        Update: {
          code?: string
          id?: string
          redeemed_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "promo_redemptions_code_fkey"
            columns: ["code"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["code"]
          },
        ]
      }
      purchases: {
        Row: {
          created_at: string
          id: string
          product_name: string | null
          provider: string
          provider_order_id: string | null
          purchased_at: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          product_name?: string | null
          provider?: string
          provider_order_id?: string | null
          purchased_at?: string
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          product_name?: string | null
          provider?: string
          provider_order_id?: string | null
          purchased_at?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      referrals: {
        Row: {
          created_at: string
          id: string
          referred_email: string | null
          referred_lead_id: string | null
          referrer_code: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          referred_email?: string | null
          referred_lead_id?: string | null
          referrer_code: string
        }
        Update: {
          created_at?: string
          id?: string
          referred_email?: string | null
          referred_lead_id?: string | null
          referrer_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "referrals_referred_lead_id_fkey"
            columns: ["referred_lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      stripe_events: {
        Row: {
          event_id: string
          received_at: string | null
          type: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          received_at?: string | null
          type: string
        }
        Update: {
          event_id?: string
          received_at?: string | null
          type?: string
        }
        Relationships: []
      }
      subscriptions: {
        Row: {
          cancel_at_period_end: boolean
          created_at: string
          current_period_end: string | null
          plan: string
          source: string
          status: string
          stripe_customer_id: string | null
          stripe_subscription_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          plan?: string
          source?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          cancel_at_period_end?: boolean
          created_at?: string
          current_period_end?: string | null
          plan?: string
          source?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_subscription_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_entitlements: {
        Row: {
          created_at: string
          expires_at: string | null
          is_founding_member: boolean
          promo_code: string | null
          source: string
          starts_at: string
          tier: Database["public"]["Enums"]["user_tier"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string | null
          is_founding_member?: boolean
          promo_code?: string | null
          source: string
          starts_at?: string
          tier?: Database["public"]["Enums"]["user_tier"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string | null
          is_founding_member?: boolean
          promo_code?: string | null
          source?: string
          starts_at?: string
          tier?: Database["public"]["Enums"]["user_tier"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_entitlements_promo_code_fkey"
            columns: ["promo_code"]
            isOneToOne: false
            referencedRelation: "promo_codes"
            referencedColumns: ["code"]
          },
        ]
      }
      user_recordings: {
        Row: {
          category: string
          created_at: string
          id: string
          name: string
          storage_path: string
          text: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          id?: string
          name: string
          storage_path: string
          text?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          name?: string
          storage_path?: string
          text?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_tiers: {
        Row: {
          created_at: string
          id: string
          payment_reference: string | null
          purchase_date: string | null
          tier: Database["public"]["Enums"]["user_tier"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          payment_reference?: string | null
          purchase_date?: string | null
          tier?: Database["public"]["Enums"]["user_tier"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          payment_reference?: string | null
          purchase_date?: string | null
          tier?: Database["public"]["Enums"]["user_tier"]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _apply_promo_entitlement: {
        Args: {
          p_code: Omit<
            Database["public"]["Tables"]["promo_codes"]["Row"],
            Database["public"]["Tables"]["promo_codes"]["ComputedFields"]
          >
          p_source: string
          p_starts: string
          p_user: string
        }
        Returns: undefined
      }
      _effective_tier: {
        Args: { p_uid: string }
        Returns: Database["public"]["Enums"]["user_tier"]
      }
      _subscription_tier: {
        Args: { p_uid: string }
        Returns: Database["public"]["Enums"]["user_tier"]
      }
      bump_ai_usage: {
        Args: { p_fn: string; p_limit: number; p_uid?: string }
        Returns: boolean
      }
      can_upload_recording: { Args: { p_uid: string }; Returns: boolean }
      claim_legacy_promo: {
        Args: Record<PropertyKey, never>
        Returns: {
          expires_at: string
          ok: boolean
          tier: Database["public"]["Enums"]["user_tier"]
        }[]
      }
      delete_user_data: { Args: { p_uid: string }; Returns: Json }
      get_my_entitlement: {
        Args: Record<PropertyKey, never>
        Returns: {
          current_period_end: string
          enforce_tiers: boolean
          expires_at: string
          free_recording_limit: number
          is_founding_member: boolean
          is_paid: boolean
          plan: string
          promo_code: string
          promo_expired: boolean
          promo_tier: Database["public"]["Enums"]["user_tier"]
          purchased_tier: Database["public"]["Enums"]["user_tier"]
          recordings_used: number
          source: string
          sub_status: string
          tier: Database["public"]["Enums"]["user_tier"]
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      redeem_promo_code: {
        Args: { p_code: string }
        Returns: {
          error: string
          expires_at: string
          ok: boolean
          tier: Database["public"]["Enums"]["user_tier"]
        }[]
      }
      submit_lead: {
        Args: {
          p_email: string
          p_last_name: string
          p_name: string
          p_ref_code: string
          p_utm_campaign: string
          p_utm_content: string
          p_utm_medium: string
          p_utm_source: string
          p_utm_term: string
        }
        Returns: {
          id: string
          referral_code: string
        }[]
      }
      tier_rank: {
        Args: { t: Database["public"]["Enums"]["user_tier"] }
        Returns: number
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
      user_tier: "free" | "tier1" | "tier2"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
      user_tier: ["free", "tier1", "tier2"],
    },
  },
} as const
