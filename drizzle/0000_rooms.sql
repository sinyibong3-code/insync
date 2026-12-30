CREATE TABLE `rooms` (
  `code` text PRIMARY KEY NOT NULL,
  `state` text NOT NULL,
  `version` integer NOT NULL DEFAULT 0,
  `expires` integer NOT NULL
);
