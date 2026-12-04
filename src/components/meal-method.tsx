import { ChevronDown } from "lucide-react";
import { formatIngredient, type MealDefinition } from "@/domain/meals";
import { cn } from "@/lib/utils";

/**
 * "How to make it", folded: what goes in and the steps. Native
 * <details>, so it opens with a tap and needs no JS. Used wherever a
 * meal is listed, so the method is never more than a tap away.
 */
export function MealMethod({
  meal,
  className,
}: {
  meal: Pick<MealDefinition, "name" | "steps" | "coreIngredients" | "flexIngredients">;
  className?: string;
}) {
  if (meal.steps.length === 0 && meal.coreIngredients.length === 0) return null;
  const extras = meal.flexIngredients ?? [];
  return (
    <details className={cn("group/method", className)}>
      <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-muted-foreground [&::-webkit-details-marker]:hidden">
        <span className="underline-offset-4 group-open/method:underline">How to make it</span>
        <ChevronDown aria-hidden className="h-3.5 w-3.5 transition-transform group-open/method:rotate-180" />
      </summary>
      <div className="mt-2 text-sm">
        {meal.coreIngredients.length > 0 && (
          <p className="text-muted-foreground">
            <span className="text-foreground">You&apos;ll need:</span>{" "}
            {meal.coreIngredients.map(formatIngredient).join(", ")}
            {extras.length > 0 && <> · nice with {extras.map(formatIngredient).join(", ")}</>}
          </p>
        )}
        {meal.steps.length > 0 && (
          <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-4 text-muted-foreground">
            {meal.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        )}
      </div>
    </details>
  );
}
