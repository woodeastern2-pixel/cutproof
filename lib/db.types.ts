// Database types for CutProof's public schema.
// In a running Amplify local stack these can be regenerated with:
//   aws amplifygen3 local gen-types --output-file lib/db.types.ts
// This hand-maintained copy mirrors migrations/20261217093000_create_cutproof_schema.sql
// plus migrations/20261217120000_cutproof_media_and_reviews.sql and
// migrations/20261217140000_cutproof_s3_and_generation.sql so the app also
// builds without Docker or an AWS account.

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      projects: {
        Row: {
          aspect_ratio: string
          client_name: string
          created_at: string
          id: number
          is_public: boolean
          kind: string
          owner_id: string
          proof_summary: string
          public_slug: string | null
          published_at: string | null
          title: string
          updated_at: string
        }
        Insert: {
          aspect_ratio?: string
          client_name?: string
          created_at?: string
          id?: never
          is_public?: boolean
          kind?: string
          owner_id?: string
          proof_summary?: string
          public_slug?: string | null
          published_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          aspect_ratio?: string
          client_name?: string
          created_at?: string
          id?: never
          is_public?: boolean
          kind?: string
          owner_id?: string
          proof_summary?: string
          public_slug?: string | null
          published_at?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      project_private: {
        Row: {
          budget_credits: number
          created_at: string
          credit_usd_cents: number
          due_date: string | null
          notes: string
          owner_id: string
          project_id: number
          updated_at: string
        }
        Insert: {
          budget_credits?: number
          created_at?: string
          credit_usd_cents?: number
          due_date?: string | null
          notes?: string
          owner_id?: string
          project_id: number
          updated_at?: string
        }
        Update: {
          budget_credits?: number
          created_at?: string
          credit_usd_cents?: number
          due_date?: string | null
          notes?: string
          owner_id?: string
          project_id?: number
          updated_at?: string
        }
        Relationships: []
      }
      cuts: {
        Row: {
          attempt_count: number
          billed_credits: number
          created_at: string
          credit_cost: number
          cut_no: number
          defect_note: string
          duration_sec: number
          fingerprint: string
          generation_provider: string
          id: number
          include_in_proof: boolean
          media_filename: string
          media_mime_type: string
          media_preview: string
          media_sha256: string | null
          media_size_bytes: number
          media_storage_key: string
          model: string
          owner_id: string
          project_id: number
          prompt_excerpt: string
          prompt_hash: string
          resolution: string
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          attempt_count?: number
          billed_credits?: number
          created_at?: string
          credit_cost: number
          cut_no: number
          defect_note?: string
          duration_sec: number
          fingerprint: string
          generation_provider?: string
          id?: never
          include_in_proof?: boolean
          media_filename?: string
          media_mime_type?: string
          media_preview?: string
          media_sha256?: string | null
          media_size_bytes?: number
          media_storage_key?: string
          model: string
          owner_id?: string
          project_id: number
          prompt_excerpt: string
          prompt_hash: string
          resolution: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          attempt_count?: number
          billed_credits?: number
          created_at?: string
          credit_cost?: number
          cut_no?: number
          defect_note?: string
          duration_sec?: number
          fingerprint?: string
          generation_provider?: string
          id?: never
          include_in_proof?: boolean
          media_filename?: string
          media_mime_type?: string
          media_preview?: string
          media_sha256?: string | null
          media_size_bytes?: number
          media_storage_key?: string
          model?: string
          owner_id?: string
          project_id?: number
          prompt_excerpt?: string
          prompt_hash?: string
          resolution?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      cut_reviews: {
        Row: {
          comment: string
          created_at: string
          cut_id: number | null
          id: number
          owner_id: string
          project_id: number
          reviewer_name: string
          reviewer_org: string
          status: string
        }
        Insert: {
          comment?: string
          created_at?: string
          cut_id?: number | null
          id?: never
          owner_id?: string
          project_id: number
          reviewer_name: string
          reviewer_org?: string
          status: string
        }
        Update: {
          comment?: string
          created_at?: string
          cut_id?: number | null
          id?: never
          owner_id?: string
          project_id?: number
          reviewer_name?: string
          reviewer_org?: string
          status?: string
        }
        Relationships: []
      }
      cut_private: {
        Row: {
          created_at: string
          cut_id: number
          negative_prompt: string
          notes: string
          owner_id: string
          project_id: number
          prompt: string
          ref_label: string
          seed_label: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          cut_id: number
          negative_prompt?: string
          notes?: string
          owner_id?: string
          project_id: number
          prompt: string
          ref_label?: string
          seed_label?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          cut_id?: number
          negative_prompt?: string
          notes?: string
          owner_id?: string
          project_id?: number
          prompt?: string
          ref_label?: string
          seed_label?: string
          updated_at?: string
        }
        Relationships: []
      }
      cut_generation: {
        Row: {
          created_at: string
          cut_id: number
          error_code: string
          error_note: string
          finished_at: string | null
          job_id: string
          model_id: string
          output_sha256: string | null
          owner_id: string
          project_id: number
          provider: string
          started_at: string
          storage_key: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          cut_id: number
          error_code?: string
          error_note?: string
          finished_at?: string | null
          job_id?: string
          model_id?: string
          output_sha256?: string | null
          owner_id?: string
          project_id: number
          provider: string
          started_at?: string
          storage_key?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          cut_id?: number
          error_code?: string
          error_note?: string
          finished_at?: string | null
          job_id?: string
          model_id?: string
          output_sha256?: string | null
          owner_id?: string
          project_id?: number
          provider?: string
          started_at?: string
          storage_key?: string
          updated_at?: string
        }
        Relationships: []
      }
      proof_events: {
        Row: {
          created_at: string
          cut_id: number | null
          digest_input: string
          event_hash: string
          event_type: string
          id: number
          owner_id: string
          payload: Json
          prev_hash: string
          project_id: number
        }
        Insert: {
          created_at?: string
          cut_id?: number | null
          digest_input: string
          event_hash: string
          event_type: string
          id?: never
          owner_id?: string
          payload?: Json
          prev_hash: string
          project_id: number
        }
        Update: {
          created_at?: string
          cut_id?: number | null
          digest_input?: string
          event_hash?: string
          event_type?: string
          id?: never
          owner_id?: string
          payload?: Json
          prev_hash?: string
          project_id?: number
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

export type Tables<
  TableName extends keyof Database['public']['Tables'],
> = Database['public']['Tables'][TableName]['Row']

export type TablesInsert<
  TableName extends keyof Database['public']['Tables'],
> = Database['public']['Tables'][TableName]['Insert']

export type TablesUpdate<
  TableName extends keyof Database['public']['Tables'],
> = Database['public']['Tables'][TableName]['Update']
