import Directory from "./directory";
import { guides, editing } from "./guides";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shared Bots · Maverick" };

export default function SharedBots() {
  if (!guides.length)
    return (
      <p>
        Shared bot guides are unavailable. Ask the Command Center administrator
        to check the catalog.
      </p>
    );
  return (
    <Directory
      editing={editing}
      bots={guides.map(
        ({
          slug,
          name,
          goal,
          team,
          reports,
          access,
          systems,
          sop,
          date,
          procedures,
          update,
        }) => ({
          slug,
          name,
          goal,
          team,
          reports,
          access,
          systems,
          sop,
          date,
          procedures,
          update,
        }),
      )}
    />
  );
}
