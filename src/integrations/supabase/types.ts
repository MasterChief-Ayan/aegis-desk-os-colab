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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      agencies: {
        Row: {
          authorized_domain: string
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          authorized_domain: string
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          authorized_domain?: string
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      agency_members: {
        Row: {
          agency_id: string
          created_at: string
          role: Database["public"]["Enums"]["agency_member_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agency_id: string
          created_at?: string
          role?: Database["public"]["Enums"]["agency_member_role"]
          user_id: string
        }
        Update: {
          agency_id?: string
          created_at?: string
          role?: Database["public"]["Enums"]["agency_member_role"]
          user_id?: string
        }
        Relationships: []
      }
      audit_actions: {
        Row: {
          agency_id: string
          action: string
          confirmation: string
          created_at: string
          id: string
          mailroom_item_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agency_id: string
          action: string
          confirmation: string
          created_at?: string
          id?: string
          mailroom_item_id: string
          user_id: string
        }
        Update: {
          agency_id?: string
          action?: string
          confirmation?: string
          created_at?: string
          id?: string
          mailroom_item_id?: string
          user_id?: string
        }
        Relationships: []
      }
      custom_folders: {
        Row: {
          agency_id: string
          created_at: string
          created_by: string
          id: string
          name: string
          rule: string
        }
        ComputedFields: never
        Insert: {
          agency_id: string
          created_at?: string
          created_by: string
          id?: string
          name: string
          rule: string
        }
        Update: {
          agency_id?: string
          created_at?: string
          created_by?: string
          id?: string
          name?: string
          rule?: string
        }
        Relationships: []
      }
      ledger_transactions: {
        Row: {
          agency_id: string
          agency_name: string
          authorized_domain: string
          created_at: string
          id: string
          intake_enabled: boolean
          intake_started_at: string | null
          milestone_1_paid_at: string | null
          milestone_1_status: string
          milestone_2_status: string
          net_lifetime_value: string
        }
        ComputedFields: never
        Insert: {
          agency_id: string
          agency_name: string
          authorized_domain: string
          created_at?: string
          id?: string
          intake_enabled?: boolean
          intake_started_at?: string | null
          milestone_1_paid_at?: string | null
          milestone_1_status?: string
          milestone_2_status?: string
          net_lifetime_value?: string
        }
        Update: {
          agency_id?: string
          agency_name?: string
          authorized_domain?: string
          created_at?: string
          id?: string
          intake_enabled?: boolean
          intake_started_at?: string | null
          milestone_1_paid_at?: string | null
          milestone_1_status?: string
          milestone_2_status?: string
          net_lifetime_value?: string
        }
        Relationships: []
      }
      mailroom_items: {
        Row: {
          agency_id: string
          archived_at: string | null
          archived_by: string | null
          approved_at: string | null
          approved_by: string | null
          counselor_email: string
          created_at: string
          fault_code: string | null
          fault_detail: string | null
          folder_key: string
          id: string
          log_code: string | null
          status: string
          subject: string
          target_country: string
        }
        ComputedFields: never
        Insert: {
          agency_id: string
          archived_at?: string | null
          archived_by?: string | null
          approved_at?: string | null
          approved_by?: string | null
          counselor_email: string
          created_at?: string
          fault_code?: string | null
          fault_detail?: string | null
          folder_key?: string
          id?: string
          log_code?: string | null
          status?: string
          subject: string
          target_country?: string
        }
        Update: {
          agency_id?: string
          archived_at?: string | null
          archived_by?: string | null
          approved_at?: string | null
          approved_by?: string | null
          counselor_email?: string
          created_at?: string
          fault_code?: string | null
          fault_detail?: string | null
          folder_key?: string
          id?: string
          log_code?: string | null
          status?: string
          subject?: string
          target_country?: string
        }
        Relationships: []
      }
      support_messages: {
        Row: {
          agency_id: string
          body: string
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          agency_id: string
          body: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          agency_id?: string
          body?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      add_agency_member: {
        Args: {
          _agency_id: string
          _email: string
          _role: Database["public"]["Enums"]["agency_member_role"]
        }
        Returns: undefined
      }
      approve_mailroom_item: {
        Args: { _confirmation: string; _item_id: string; _user_id: string }
        Returns: undefined
      }
      archive_mailroom_item: {
        Args: { _item_id: string; _reason: string }
        Returns: undefined
      }
      create_agency_record: {
        Args: {
          _agency_name: string
          _authorized_domain: string
          _milestone_1_status: string
          _milestone_2_status: string
          _net_lifetime_value: string
        }
        Returns: Database["public"]["Tables"]["ledger_transactions"]["Row"][]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_agency_member: { Args: { _agency_id: string }; Returns: boolean }
      is_platform_admin: { Args: never; Returns: boolean }
      set_agency_intake: {
        Args: { _enabled: boolean; _transaction_id: string }
        Returns: {
          intake_enabled: boolean
          intake_started_at: string
        }[]
      }
    }
    Enums: {
      agency_member_role: "agency_admin" | "counselor"
      app_role: "admin" | "staff"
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
      agency_member_role: ["agency_admin", "counselor"],
      app_role: ["admin", "staff"],
    },
  },
} as const
