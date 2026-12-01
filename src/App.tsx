import { Layout } from "./components/Layout";
import { useRoute } from "./lib/router";
import { ActivityPage } from "./pages/Activity";
import { AskPage } from "./pages/Ask";
import { BoardPage } from "./pages/Board";
import { DeskPage } from "./pages/Desk";
import { LandingPage } from "./pages/Landing";
import { QuestionPage } from "./pages/Question";

export default function App() {
  const route = useRoute();

  return (
    <Layout>
      {route.name === "landing" ? <LandingPage /> : null}
      {route.name === "board" ? <BoardPage /> : null}
      {route.name === "question" ? <QuestionPage questionId={route.id} /> : null}
      {route.name === "ask" ? <AskPage /> : null}
      {route.name === "desk" ? <DeskPage /> : null}
      {route.name === "activity" ? <ActivityPage /> : null}
    </Layout>
  );
}
