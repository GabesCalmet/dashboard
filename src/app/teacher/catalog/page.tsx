import { BookOpen } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { listCourses } from "@/server/queries/catalog";

export default async function TeacherCatalogPage() {
  const courses = await listCourses();

  return (
    <div>
      <PageHeader title="Cursos" description="Catálogo de cursos da escola." />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {courses.map((c) => (
          <Card key={c.id}>
            <CardContent className="space-y-2 pt-6">
              <p className="font-medium">{c.name}</p>
              {c.description && <p className="text-xs text-muted-foreground">{c.description}</p>}
              {c.materialUrl && (
                <Button asChild size="sm" className="bg-blue-600 text-white hover:bg-blue-700">
                  <a href={c.materialUrl} target="_blank" rel="noopener noreferrer">
                    <BookOpen className="size-4" /> Material didático
                  </a>
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
        {courses.length === 0 && (
          <p className="col-span-full py-10 text-center text-muted-foreground">
            Nenhum curso cadastrado ainda.
          </p>
        )}
      </div>
    </div>
  );
}
