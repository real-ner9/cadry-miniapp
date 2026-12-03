-- CreateTable
CREATE TABLE "WebLogin" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),

    CONSTRAINT "WebLogin_pkey" PRIMARY KEY ("id")
);
