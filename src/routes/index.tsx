import { createFileRoute } from "@tanstack/react-router";
import { MeridianGame } from "@/components/meridian-game";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <MeridianGame />;
}
