This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

The homepage is a full-screen MuJoCo simulation rendered with Filament. Use WASD or the arrow keys to move, **E** to open a nearby exhibit, and **R** to reset. The camera follows the robot. Drag to orbit or scroll to zoom. Click an exhibit to walk over and open it. On a touchscreen, tap the floor to walk there and pinch to zoom.

Open `public/mujoco/portfolio.xml` in MuJoCo to inspect the scene and its actuators. Add `public/resume.pdf` before building to enable the résumé PDF link. Place self-contained, upright GLB exports at `public/rocket.glb` and `public/frc-robot.glb` to replace the illustrative exhibits in the browser.

The Unitree G1 model and meshes are vendored from [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie/tree/98a70c569c4c1b6da467a20012f766ee1f8dc521/unitree_g1) under BSD-3-Clause. The portfolio attaches `public/mujoco/unitree_g1/g1.mjz` to a planar drive base and uses a scripted gait. Extract that archive to open the unmodified `g1.xml` with its meshes. The archive’s `model.xml` is the portfolio adaptation.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
