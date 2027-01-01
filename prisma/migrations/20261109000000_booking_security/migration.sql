CREATE TYPE "Role" AS ENUM ('STUDENT', 'ADMIN');
ALTER TABLE "Student" ADD COLUMN "role" "Role" NOT NULL DEFAULT 'STUDENT';
ALTER TABLE "Booking" ADD COLUMN "organizerId" INTEGER;
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "Student"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Pool" ADD CONSTRAINT "Pool_capacity_check" CHECK ("capacity" >= 0 AND "remainingSeats" >= 0 AND "remainingSeats" <= "capacity");
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_groupSize_check" CHECK ("groupSize" BETWEEN 1 AND 4);
