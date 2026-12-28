import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import type { LoadErrorKind } from "@/lib/dashboard/load-error";

/**
 * DASH-11 error state (#70): a temporary failure offers a retry; a permanent one says that
 * retrying will not help, so it offers none.
 */
export function LoadError({
  kind,
  retryHref,
  title = "Couldn't load your study time",
  temporaryText = "The connection to the server failed. Your tracked time is safe. Try again in a moment.",
  permanentText = "Something on our side needs fixing, so trying again won't help yet. Your tracked time is safe. Check back later.",
}: {
  kind: LoadErrorKind;
  retryHref: string;
  /** Other pages with the same pattern (DGN-46) say what they could not load. */
  title?: string;
  temporaryText?: string;
  permanentText?: string;
}) {
  return (
    <Card role="alert">
      <CardTitle>{title}</CardTitle>
      {kind === "temporary" ? (
        <>
          <p className="text-sm">{temporaryText}</p>
          <Button asChild variant="outline" size="sm" className="self-start">
            <a href={retryHref}>Try again</a>
          </Button>
        </>
      ) : (
        <p className="text-sm">{permanentText}</p>
      )}
    </Card>
  );
}
