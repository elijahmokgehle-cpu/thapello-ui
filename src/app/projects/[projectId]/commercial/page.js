import ProjectCommercialOverview from "../../../components/ProjectCommercialOverview.jsx";

export default async function ProjectCommercialPage({ params }) {
  const { projectId } = await params;
  return <ProjectCommercialOverview projectId={projectId} />;
}
