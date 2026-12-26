# Project instructions

- The owner applies all Supabase database changes personally. Do not run SQL, migrations, or other changes against the owner's Supabase project.
- Put any necessary, rerunnable SQL in the `supabase/` directory and tell the owner which file to run and when it must be applied. Local database tests are fine.
- Deploy website changes only when requested. If a release depends on a database upgrade, wait until the owner confirms that the SQL has been applied before deploying.
