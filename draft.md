smoke webgpu webgl js tests to easy click and run, save log to test browser apps


need improve and/or generalize harness approach to be able to use in our future projects. so i refer this repo in new project and told agent to use like this.

i like how we done it in

https://github.com/luncat8/galaxy-flythrough/src/webgpu-smoke.html
also look in
https://github.com/luncat8/fluid/experiments/browser-tests.html
https://github.com/luncat8/planet-geotectonics/...
to see is they has good ideas worth to implement

we run test by 
'_run_webgpu-smoke.py' or '_run_webgl-smoke.py' to keep good timer precision without CORS
it measure all need, save log, make screenshots.
it is for webGPU but we can use similar for any test that need real browser instead of sandbox, real hardware performance or that need user visual confirmation.

after done add to readme short prompt and necessary info.
think about use case:
i want such gpu test
i open this repo readme and from top copy prompt to agent
i paste this prompt to chat and agent read this repo and copy/implement similar approach


so
if agent want test on real browser or GPU - he prepare one (better) or more files that user can run & save result. files typically run using py launchers with all necessary parameters. user should not spend time on thinking what arguments use or how to find some gui feature - all should be prepared (if possible).
launch - view - save result

then working on the some project
LLM review log
and if data is useful and possible - put Distilled numbers in experiments/logs/*version-timestamp*.txt.
and delete log itself. to avoid project will be flooded with a lot of big old logs

maybe good to note this in some log related info