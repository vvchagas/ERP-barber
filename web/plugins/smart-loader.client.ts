export default defineNuxtPlugin((nuxtApp) => {
  const loader = useSmartLoader();
  let taskSequence = 0;
  let pageTaskId: string | null = null;

  const updateConnection = () => loader.updateNetwork(getNetworkState());
  updateConnection();

  const connection = (navigator as Navigator & { connection?: EventTarget }).connection;
  const finishPageTask = () => {
    if (!pageTaskId) return;
    loader.finish(pageTaskId);
    pageTaskId = null;
  };

  window.addEventListener("online", updateConnection);
  window.addEventListener("offline", updateConnection);
  connection?.addEventListener("change", updateConnection);
  nuxtApp.hook("page:start", () => {
    finishPageTask();
    pageTaskId = `page-${++taskSequence}`;
    loader.begin(pageTaskId, 350);
  });
  nuxtApp.hook("page:finish", finishPageTask);
  nuxtApp.hook("app:suspense:resolve", finishPageTask);

  window.addEventListener("pagehide", () => {
    finishPageTask();
    window.removeEventListener("online", updateConnection);
    window.removeEventListener("offline", updateConnection);
    connection?.removeEventListener("change", updateConnection);
  }, { once: true });
});
