# Booking security migration

Back up the database and test the migration on a copy before deployment. The migration adds a default STUDENT role and an optional booking organizer. Existing bookings have no organizer and cannot be cancelled through the API until an administrator identifies the correct organizer and updates the record. Do not infer organizers from old membership rows: earlier versions allowed duplicate and arbitrary members.

The migration adds capacity and group-size checks. If existing records violate them, deployment fails rather than silently changing data. Reconcile invalid rows against authoritative records before retrying.

All accounts initially have the STUDENT role. To bootstrap an administrator, use a trusted database administration connection to update the role of a verified existing account by its exact email. Restrict database access and record this administrative action. Never expose role assignment through public signup.

The application uses PostgreSQL transaction advisory locks for booking members, in sorted ID order, before checking for a confirmed booking in the same batch. The conditional pool decrement and booking creation remain in the same transaction. All booking writers must follow this locking protocol; direct database writes can bypass it. Before production, run integration tests against PostgreSQL for parallel bookings, cancellations, migration on existing data, and pool capacity invariants.
