CREATE TABLE "cad_file_links" (
	"cad_id" uuid NOT NULL,
	"print_id" uuid NOT NULL,
	CONSTRAINT "cad_file_links_cad_id_print_id_pk" PRIMARY KEY("cad_id","print_id")
);
--> statement-breakpoint
ALTER TABLE "cad_file_links" ADD CONSTRAINT "cad_file_links_cad_id_model_files_id_fk" FOREIGN KEY ("cad_id") REFERENCES "public"."model_files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cad_file_links" ADD CONSTRAINT "cad_file_links_print_id_model_files_id_fk" FOREIGN KEY ("print_id") REFERENCES "public"."model_files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cad_file_links_print_idx" ON "cad_file_links" USING btree ("print_id");