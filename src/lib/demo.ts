/** True only on a preview build without sign-in: the app then runs on sample data in the browser and never calls the server. */
export const DEMO = process.env.NEXT_PUBLIC_DEMO === "1";
