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
      intake_jobs: {
        Row: {
          agency_id: string
          attempts: number
          created_at: string
          dedupe_key: string
          id: number
          kind: string
          last_error: string | null
          locked_at: string | null
          max_attempts: number
          note: string | null
          payload: Json
          run_after: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agency_id: string
          attempts?: number
          created_at?: string
          dedupe_key: string
          id?: number
          kind: string
          last_error?: string | null
          locked_at?: string | null
          max_attempts?: number
          note?: string | null
          payload?: Json
          run_after?: string
          status?: string
          updated_at?: string
        }
        Update: {
          agency_id?: string
          attempts?: number
          created_at?: string
          dedupe_key?: string
          id?: number
          kind?: string
          last_error?: string | null
          locked_at?: string | null
          max_attempts?: number
          note?: string | null
          payload?: Json
          run_after?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      agency_mailboxes: {
        Row: {
          agency_id: string
          connected_at: string
          connected_by: string | null
          email_address: string
          id: string
          last_error: string | null
          last_history_id: string | null
          refresh_token_ciphertext: string | null
          status: string
          updated_at: string
          watch_expires_at: string | null
        }
        ComputedFields: never
        Insert: {
          agency_id: string
          connected_at?: string
          connected_by?: string | null
          email_address: string
          id?: string
          last_error?: string | null
          last_history_id?: string | null
          refresh_token_ciphertext?: string | null
          status?: string
          updated_at?: string
          watch_expires_at?: string | null
        }
        Update: {
          agency_id?: string
          connected_at?: string
          connected_by?: string | null
          email_address?: string
          id?: string
          last_error?: string | null
          last_history_id?: string | null
          refresh_token_ciphertext?: string | null
          status?: string
          updated_at?: string
          watch_expires_at?: string | null
        }
        Relationships: []
      }
      mail_sub_items: {
        Row: {
          agency_id: string
          approved_at: string | null
          approved_by: string | null
          concern_level: Database["public"]["Enums"]["concern_level"]
          concern_reason: string | null
          created_at: string
          evidence_checked: boolean
          id: string
          mailroom_item_id: string
          position: number
          status: string
          summary: string
          topic: Database["public"]["Enums"]["sub_item_topic"]
        }
        ComputedFields: never
        Insert: {
          agency_id: string
          approved_at?: string | null
          approved_by?: string | null
          concern_level?: Database["public"]["Enums"]["concern_level"]
          concern_reason?: string | null
          created_at?: string
          evidence_checked: boolean
          id?: string
          mailroom_item_id: string
          position: number
          status?: string
          summary: string
          topic: Database["public"]["Enums"]["sub_item_topic"]
        }
        Update: {
          agency_id?: string
          approved_at?: string | null
          approved_by?: string | null
          concern_level?: Database["public"]["Enums"]["concern_level"]
          concern_reason?: string | null
          created_at?: string
          evidence_checked?: boolean
          id?: string
          mailroom_item_id?: string
          position?: number
          status?: string
          summary?: string
          topic?: Database["public"]["Enums"]["sub_item_topic"]
        }
        Relationships: []
      }
      activity_log: {
        Row: {
          action: string
          agency_id: string
          created_at: string
          details: Json
          id: string
          subject_id: string
          subject_type: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          agency_id: string
          created_at?: string
          details?: Json
          id?: string
          subject_id: string
          subject_type: string
          user_id?: string | null
        }
        Update: {
          action?: string
          agency_id?: string
          created_at?: string
          details?: Json
          id?: string
          subject_id?: string
          subject_type?: string
          user_id?: string | null
        }
        Relationships: []
      }
      student_identifiers: {
        Row: {
          added_at: string
          added_by: string | null
          agency_id: string
          display_hint: string | null
          id: string
          relationship: Database["public"]["Enums"]["identifier_relationship"]
          student_id: string
          type: Database["public"]["Enums"]["identifier_type"]
          value: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by?: string | null
          agency_id: string
          display_hint?: string | null
          id?: string
          relationship?: Database["public"]["Enums"]["identifier_relationship"]
          student_id: string
          type: Database["public"]["Enums"]["identifier_type"]
          value: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          agency_id?: string
          display_hint?: string | null
          id?: string
          relationship?: Database["public"]["Enums"]["identifier_relationship"]
          student_id?: string
          type?: Database["public"]["Enums"]["identifier_type"]
          value?: string
        }
        Relationships: []
      }
      students: {
        Row: {
          agency_id: string
          created_at: string
          created_by: string | null
          display_name: string
          id: string
          merged_into: string | null
          status: string
          student_code: string
        }
        ComputedFields: never
        Insert: {
          agency_id: string
          created_at?: string
          created_by?: string | null
          display_name: string
          id?: string
          merged_into?: string | null
          status?: string
          student_code: string
        }
        Update: {
          agency_id?: string
          created_at?: string
          created_by?: string | null
          display_name?: string
          id?: string
          merged_into?: string | null
          status?: string
          student_code?: string
        }
        Relationships: []
      }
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
          received_at: string | null
          gmail_thread_id: string | null
          gmail_message_id: string | null
          match_suggestion_ids: string[]
          match_reason: string | null
          match_status: Database["public"]["Enums"]["mail_match_status"]
          student_id: string | null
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
          received_at?: string | null
          gmail_thread_id?: string | null
          gmail_message_id?: string | null
          match_suggestion_ids?: string[]
          match_reason?: string | null
          match_status?: Database["public"]["Enums"]["mail_match_status"]
          student_id?: string | null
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
          received_at?: string | null
          gmail_thread_id?: string | null
          gmail_message_id?: string | null
          match_suggestion_ids?: string[]
          match_reason?: string | null
          match_status?: Database["public"]["Enums"]["mail_match_status"]
          student_id?: string | null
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
      disconnect_agency_mailbox: {
        Args: { _agency_id: string }
        Returns: undefined
      }
      retry_intake_job: {
        Args: { _job_id: number }
        Returns: undefined
      }
      intake_failures: {
        Args: { _agency_id: string }
        Returns: { job_id: number; kind: string; gmail_message_id: string | null; attempts: number; last_error: string | null; failed_at: string }[]
      }
      intake_health: {
        Args: { _agency_id: string }
        Returns: { waiting: number; working: number; could_not_process: number; processed_last_day: number }[]
      }
      store_processed_mail: {
        Args: { _mail: Json }
        Returns: string
      }
      release_intake_job: {
        Args: { _job_id: number }
        Returns: undefined
      }
      fail_intake_job: {
        Args: { _job_id: number; _error: string; _give_up?: boolean }
        Returns: string
      }
      complete_intake_job: {
        Args: { _job_id: number; _note: string }
        Returns: undefined
      }
      claim_intake_jobs: {
        Args: { _limit: number }
        Returns: Database["public"]["Tables"]["intake_jobs"]["Row"][]
      }
      enqueue_intake_job: {
        Args: { _agency_id: string; _kind: string; _payload: Json; _dedupe_key: string }
        Returns: boolean
      }
      approve_sub_item: {
        Args: { _sub_item_id: string; _confirmation: string }
        Returns: undefined
      }
      merge_students: {
        Args: { _keep_id: string; _remove_id: string; _confirmation: string }
        Returns: undefined
      }
      mark_mail_not_student: {
        Args: { _item_id: string }
        Returns: undefined
      }
      assign_mail_to_student: {
        Args: { _item_id: string; _student_id: string; _link_sender: boolean; _relationship: Database["public"]["Enums"]["identifier_relationship"] }
        Returns: undefined
      }
      link_student_identifier: {
        Args: { _student_id: string; _type: Database["public"]["Enums"]["identifier_type"]; _value: string; _relationship: Database["public"]["Enums"]["identifier_relationship"] }
        Returns: undefined
      }
      create_student: {
        Args: { _agency_id: string; _display_name: string }
        Returns: Database["public"]["Tables"]["students"]["Row"][]
      }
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
      concern_level: "none" | "low" | "medium" | "high"
      sub_item_topic: "english_test" | "bank_statement" | "passport" | "offer_letter" | "visa" | "housing" | "fees" | "other"
      mail_match_status: "matched" | "unsure" | "not_student"
      identifier_relationship: "self" | "parent" | "guardian" | "sibling" | "other"
      identifier_type: "email" | "passport" | "application_number"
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
      concern_level: ["none", "low", "medium", "high"],
      sub_item_topic: ["english_test", "bank_statement", "passport", "offer_letter", "visa", "housing", "fees", "other"],
      mail_match_status: ["matched", "unsure", "not_student"],
      identifier_relationship: ["self", "parent", "guardian", "sibling", "other"],
      identifier_type: ["email", "passport", "application_number"],
      agency_member_role: ["agency_admin", "counselor"],
      app_role: ["admin", "staff"],
    },
  },
} as const
