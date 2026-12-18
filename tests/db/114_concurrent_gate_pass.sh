#!/bin/bash
# Migration 114: 12 dispatches at the same moment (12 sessions) must get 12 DIFFERENT gate pass numbers 0001..0012.
#   bash tests/db/build_local_db.sh 114 && bash tests/db/114_concurrent_gate_pass.sh
set -e
P() { su postgres -c "psql -q -tA -v ON_ERROR_STOP=1 -d erp_test -c \"$1\""; }
P "INSERT INTO auth.users (id, email) VALUES ('c0000000-0000-0000-0000-0000000000a1','x@t') ON CONFLICT DO NOTHING; UPDATE public.users SET role_key='Admin', status='active' WHERE id='c0000000-0000-0000-0000-0000000000a1';" >/dev/null
for i in $(seq 1 12); do P "INSERT INTO public.machine_log (id,bom_key,serial_no,stage,status,created_date,history,current_department) VALUES (90$i,'M-10','C-$i','Ready','completed',current_date,'[]','Ready');" >/dev/null; done
for i in $(seq 1 12); do
  ( su postgres -c "psql -q -tA -d erp_test" <<SQL >> /tmp/gp114.out 2>&1
BEGIN; SELECT set_config('request.jwt.claim.sub','c0000000-0000-0000-0000-0000000000a1',true); SET LOCAL ROLE authenticated;
SELECT public.dispatch_machine(90$i, '{"vehicleNo":"GJ05AB1234","signatureSvg":"<svg/>"}'::jsonb)->>'gatePassNo'; COMMIT;
SQL
  ) &
done
wait
N=$(P "SELECT count(DISTINCT gate_pass_no) FROM public.machine_dispatches WHERE machine_id BETWEEN 901 AND 9012")
M=$(P "SELECT max(gate_pass_seq) FROM public.machine_dispatches")
rm -f /tmp/gp114.out
if [ "$N" = "12" ] && [ "$M" = "12" ]; then echo "PASSED: 12 concurrent dispatches, 12 distinct numbers, max seq 12"; else echo "FAILED: distinct=$N max=$M"; exit 1; fi
