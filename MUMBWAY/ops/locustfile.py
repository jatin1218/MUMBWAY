from locust import HttpUser, task, between


class Rider(HttpUser):
    wait_time = between(0.25, 0.65)

    @task
    def search(self):
        self.client.get("/api/v1/stations?q=And")

    @task
    def plan(self):
        self.client.get("/api/v1/routes/plan?source=VR&destination=TNA")
