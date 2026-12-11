-- ROLLBACK for 098. Run ONLY with the owner's yes. Drops only the indexes 098 added
-- (indexes hold no data). No policy, table or row is touched.

DROP INDEX IF EXISTS public.bom_definitions_updated_by_idx;
DROP INDEX IF EXISTS public.settings_updated_by_idx;
DROP INDEX IF EXISTS public.purchase_orders_created_by_idx;
DROP INDEX IF EXISTS public.inward_log_created_by_idx;
DROP INDEX IF EXISTS public.outward_log_created_by_idx;
DROP INDEX IF EXISTS public.machine_log_created_by_idx;
DROP INDEX IF EXISTS public.machine_log_hold_by_idx;
DROP INDEX IF EXISTS public.handover_events_accepted_by_idx;
DROP INDEX IF EXISTS public.handover_events_main_employee_id_idx;
DROP INDEX IF EXISTS public.handover_events_released_by_idx;
DROP INDEX IF EXISTS public.handover_events_sent_by_idx;
DROP INDEX IF EXISTS public.handover_events_accepted_by_signature_id_idx;
DROP INDEX IF EXISTS public.handover_events_main_employee_signature_id_idx;
DROP INDEX IF EXISTS public.handover_events_sent_by_signature_id_idx;
DROP INDEX IF EXISTS public.checklist_templates_created_by_idx;
DROP INDEX IF EXISTS public.checklist_responses_submitted_by_idx;
DROP INDEX IF EXISTS public.checklist_responses_template_id_idx;
DROP INDEX IF EXISTS public.pending_handover_items_raised_by_idx;
DROP INDEX IF EXISTS public.pending_handover_items_received_by_idx;
DROP INDEX IF EXISTS public.pending_handover_items_resolved_by_idx;
DROP INDEX IF EXISTS public.machine_attachments_uploaded_by_idx;
DROP INDEX IF EXISTS public.department_ratings_handover_id_idx;
DROP INDEX IF EXISTS public.department_ratings_overridden_by_idx;
DROP INDEX IF EXISTS public.pending_item_receipts_received_by_idx;
DROP INDEX IF EXISTS public.pending_item_fits_fitted_by_idx;
DROP INDEX IF EXISTS public.pending_log_bom_key_idx;
DROP INDEX IF EXISTS public.item_history_created_by_idx;
DROP INDEX IF EXISTS public.items_deactivated_by_idx;
